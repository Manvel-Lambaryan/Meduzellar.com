'use client';

/**
 * The assistant's conversations. The server keeps no text (MA-DEC-043): history lives in this
 * browser under the signed-in account's id, and signing out removes it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { api, type AccountStatus } from '../../(auth)/api';
import {
  readStatus,
  streamAnswer,
  type Allowance,
  type AnswerResult,
  type AssistantStatus,
} from './api';
import { contextFor, refusals, type Turn } from './context';
import { readAction, readSources, restored, type TurnAction } from './targets';

export type { Turn } from './context';

export type Conversation = { id: string; title: string; updatedAt: number; turns: Turn[] };

export type AssistantState = {
  /** The history of the signed-in account is read. */
  loaded: boolean;
  /** Newest first. */
  conversations: Conversation[];
  current: string;
  draft: string;
  /** The answer being written. */
  writing: { conversationId: string; turnId: string } | null;
  /** Why the last request of a conversation got no complete answer. */
  failed: { conversationId: string; code: string; retryAfter?: number | undefined } | null;
  status: AssistantStatus | 'loading' | 'unavailable';
};

/** The starting points of a new conversation, and the draft each one begins. */
export const starters = [
  {
    id: 'summarise',
    icon: 'file',
    title: 'Summarise a document',
    text: 'Paste a text and get the key points.',
    draft: 'Summarise the key points of this text: ',
  },
  {
    id: 'message',
    icon: 'edit',
    title: 'Draft a message',
    text: 'Write a polite reply in a tone you choose.',
    draft: 'Draft a polite reply to this message: ',
  },
  {
    id: 'interview',
    icon: 'briefcase',
    title: 'Prepare for an interview',
    text: 'Practise questions for a role you applied to.',
    draft: 'Help me prepare for a job interview.',
  },
  {
    id: 'product',
    icon: 'box',
    title: 'Explain a product listing',
    text: 'Understand what is included before you buy.',
    draft: 'Explain what this product listing includes: ',
  },
] as const;

const prefix = 'mdz-ai:';
const kept = 50;
const initial: AssistantState = {
  loaded: false,
  conversations: [],
  current: '',
  draft: '',
  writing: null,
  failed: null,
  status: 'loading',
};

let state = initial;
let owner: string | null = null;
/** The request in progress; only its own events may change the conversation. */
let running: AbortController | null = null;
/** A question entered before the history was read; it is sent once it is. */
let waiting = false;
let saving: number | undefined;
const listeners = new Set<() => void>();
const publish = () => listeners.forEach((listener) => listener());

function set(change: Partial<AssistantState>) {
  state = { ...state, ...change };
  publish();
  if (owner && (change.conversations || change.current !== undefined)) {
    saving ??= window.setTimeout(save, 500);
  }
}

function save() {
  window.clearTimeout(saving);
  saving = undefined;
  if (!owner) return;
  // An empty conversation is kept only while it is the one on screen.
  let conversations = state.conversations
    .filter((entry) => entry.turns.length || entry.id === state.current)
    .slice(0, kept);
  for (;;) {
    try {
      window.localStorage.setItem(
        prefix + owner,
        JSON.stringify({ current: state.current, conversations }),
      );
      return;
    } catch {
      // Storage is full or blocked: the oldest conversations go first.
      if (conversations.length <= 1) return;
      conversations = conversations.slice(0, -1);
    }
  }
}

const isTurn = (value: unknown): value is Turn => {
  const turn = value as Partial<Turn> | null;
  return (
    typeof turn?.id === 'string' &&
    (turn.from === 'you' || turn.from === 'ai') &&
    typeof turn.text === 'string'
  );
};

/** `reloaded`: the page was opened again, so nothing is still running. */
function read(
  account: string,
  reloaded = false,
): { conversations: Conversation[]; current: string } | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(prefix + account) ?? 'null') as {
      current?: unknown;
      conversations?: unknown;
    } | null;
    if (!saved || !Array.isArray(saved.conversations)) return null;
    const conversations = (saved.conversations as (Partial<Conversation> | null)[])
      .filter(
        (entry): entry is Conversation =>
          typeof entry?.id === 'string' &&
          typeof entry.title === 'string' &&
          typeof entry.updatedAt === 'number' &&
          Array.isArray(entry.turns),
      )
      // An answer cut off before its first words has nothing to show.
      .map((entry) => ({
        ...entry,
        turns: entry.turns.filter(isTurn).flatMap((turn) => {
          if (turn.from === 'you') return [turn];
          const stored = readAction(turn.action);
          const action = stored && reloaded ? restored(stored) : stored;
          if (!turn.text && !action) return [];
          const sources = readSources(turn.sources);
          return [{ ...turn, action, sources: sources.length ? sources : undefined }];
        }),
      }))
      .filter((entry) => entry.turns.length || entry.id === saved.current);
    return { conversations, current: typeof saved.current === 'string' ? saved.current : '' };
  } catch {
    return null;
  }
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const blank = (): Conversation => ({
  id: newId(),
  title: 'New conversation',
  updatedAt: Date.now(),
  turns: [],
});

/** The same list with a conversation that `current` can point to. */
function withCurrent(conversations: Conversation[], current: string) {
  if (conversations.some((entry) => entry.id === current)) return { conversations, current };
  const recent = conversations.find((entry) => entry.turns.length);
  if (recent) return { conversations, current: recent.id };
  const fresh = conversations[0] ?? blank();
  return { conversations: conversations.length ? conversations : [fresh], current: fresh.id };
}

/** Ends the request in progress without applying anything more from it. */
function halt() {
  const controller = running;
  running = null;
  controller?.abort();
}

/** Another tab saved the history, or signed out. */
function onStorage(event: StorageEvent) {
  if (!owner || (event.key !== null && event.key !== prefix + owner)) return;
  const saved = read(owner);
  // What this tab is writing, or has started and not sent, stays.
  const mine = state.conversations.filter(
    (entry) =>
      entry.id === state.writing?.conversationId ||
      (entry.id === state.current && !entry.turns.length),
  );
  if (!saved) {
    halt();
    owner = null;
    set({ writing: null, failed: null, draft: '', ...withCurrent([], '') });
    return;
  }
  const others = saved.conversations.filter((entry) => !mine.some((own) => own.id === entry.id));
  // Not through `set`: saving again here would bounce between the two tabs.
  state = { ...state, ...withCurrent([...mine, ...others], state.current) };
  publish();
}

export async function refreshStatus(): Promise<void> {
  const result = await readStatus();
  if (result.ok) set({ status: result.data });
  // A lost connection says nothing about the assistant: what was known stays.
  else if (result.status !== 0 || typeof state.status !== 'object') set({ status: 'unavailable' });
}

/** Reads the signed-in account's history and the service's state. Another account starts clean. */
export async function openAssistant(): Promise<void> {
  window.addEventListener('pagehide', save);
  window.addEventListener('storage', onStorage);
  // Nothing of a previous account is shown before this one is known.
  set({ loaded: false });
  const [account] = await Promise.all([api<AccountStatus>('account'), refreshStatus()]);
  const id = account.ok ? account.data.accountId : null;
  if (id && id !== owner) {
    halt();
    const saved = read(id, true);
    // Another account's draft doesn't follow. What was typed while this page loaded stays.
    const draft = owner ? '' : state.draft;
    owner = id;
    set({
      writing: null,
      failed: null,
      draft,
      ...withCurrent(saved?.conversations ?? [], saved?.current ?? ''),
    });
  } else if (!id && account.status === 401) {
    halt();
    owner = null;
    set({ writing: null, failed: null, draft: '', ...withCurrent([], '') });
  } else set(withCurrent(state.conversations, state.current));
  set({ loaded: true });
  if (waiting) {
    waiting = false;
    send();
  }
}

/** Signing out: nothing of this person's history stays in the browser. */
export function forgetAssistant() {
  halt();
  owner = null;
  window.clearTimeout(saving);
  saving = undefined;
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(prefix))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Storage is blocked, so nothing was kept.
  }
  state = initial;
  publish();
}

const find = (id: string) => state.conversations.find((entry) => entry.id === id);

/** Runs a proposed action once its answer has arrived; set by ./actions. */
let runAction: ((conversationId: string, turnId: string) => void) | null = null;
export const setActionRunner = (run: (conversationId: string, turnId: string) => void) => {
  runAction = run;
};

export const actionOf = (conversationId: string, turnId: string) =>
  find(conversationId)?.turns.find((turn) => turn.id === turnId)?.action;

/** Changes the turn's action, unless the turn now holds another one or is gone. */
export function updateAction(
  conversationId: string,
  turnId: string,
  actionId: string,
  change: Partial<TurnAction>,
) {
  editTurn(conversationId, turnId, (turn) =>
    turn.action?.id === actionId ? { ...turn, action: { ...turn.action, ...change } } : turn,
  );
}

function editTurn(conversationId: string, turnId: string, edit: (turn: Turn) => Turn | null) {
  set({
    conversations: state.conversations.map((entry) =>
      entry.id === conversationId
        ? {
            ...entry,
            turns: entry.turns.flatMap((turn) => (turn.id === turnId ? (edit(turn) ?? []) : turn)),
          }
        : entry,
    ),
  });
}

/** Marks whether Gemini refused the question that the answer `turnId` belongs to. */
function markQuestion(conversationId: string, turnId: string, refused: boolean) {
  const turns = find(conversationId)?.turns ?? [];
  const question = turns[turns.findIndex((turn) => turn.id === turnId) - 1];
  if (question?.from !== 'you' || Boolean(question.refused) === refused) return;
  editTurn(conversationId, question.id, (turn) => ({ ...turn, refused }));
}

function applyRemaining(remaining: number) {
  const status = state.status;
  if (typeof status !== 'object') return;
  const { allowance } = status;
  set({
    status: {
      ...status,
      allowance: { ...allowance, remaining, used: allowance.limit - remaining },
    },
  });
}

function settle(
  conversationId: string,
  turnId: string,
  text: string,
  result: AnswerResult,
  previous?: Turn,
) {
  if (result.kind === 'done') markQuestion(conversationId, turnId, false);
  else if (result.kind === 'failed' && refusals.has(result.code)) {
    markQuestion(conversationId, turnId, true);
  }
  const action = actionOf(conversationId, turnId);
  if (result.kind === 'done') {
    const end = result.finish === 'length' ? 'length' : undefined;
    editTurn(conversationId, turnId, (turn) => ({ ...turn, text, end }));
  } else if (text || action) {
    const end =
      result.kind === 'cancelled'
        ? 'stopped'
        : result.code === 'AI_BLOCKED'
          ? 'blocked'
          : 'interrupted';
    // An action of an answer that didn't finish waits for the person.
    editTurn(conversationId, turnId, (turn) => ({
      ...turn,
      text,
      end,
      ...(turn.action?.status === 'new' ? { action: { ...turn.action, status: 'idle' } } : {}),
    }));
  } else {
    // Nothing arrived: an answer being rewritten comes back, a new one disappears.
    editTurn(conversationId, turnId, () => previous ?? null);
  }
  const failed =
    result.kind === 'failed'
      ? { conversationId, code: result.code, retryAfter: result.retryAfter }
      : result.kind === 'cancelled' && !text && !previous
        ? { conversationId, code: 'STOPPED' }
        : null;
  set({ writing: null, failed });
  save();
  const remaining = result.kind === 'cancelled' ? undefined : result.remaining;
  if (remaining !== undefined && typeof state.status === 'object') applyRemaining(remaining);
  else void refreshStatus();
  if (result.kind === 'done' && action?.status === 'new') runAction?.(conversationId, turnId);
}

/** One request for the answer `turnId`. Nothing is retried by itself. */
async function write(conversationId: string, turnId: string, previous?: Turn) {
  const controller = new AbortController();
  running = controller;
  set({ writing: { conversationId, turnId }, failed: null });
  let text = '';
  const result = await streamAnswer(contextFor(find(conversationId)?.turns ?? [], turnId), {
    signal: controller.signal,
    onText: (part) => {
      if (running !== controller) return;
      text += part;
      editTurn(conversationId, turnId, (turn) => ({ ...turn, text }));
    },
    onSources: (sources) => {
      if (running !== controller) return;
      editTurn(conversationId, turnId, (turn) => ({ ...turn, sources }));
    },
    onAction: (action) => {
      if (running !== controller) return;
      editTurn(conversationId, turnId, (turn) => ({ ...turn, action }));
    },
  });
  if (running !== controller) return;
  running = null;
  settle(conversationId, turnId, text, result, previous);
}

const titleFrom = (text: string) => {
  const starter = starters.find((entry) => text.startsWith(entry.draft.trim()));
  if (starter) return starter.title;
  const short = text.replace(/\s+/g, ' ').replace(/[.?!:]+$/, '');
  return short.length > 40 ? `${short.slice(0, 39).trimEnd()}…` : short;
};

/** An answer that is still empty. It reads as cut off if the page goes before it arrives. */
const pending = (): Turn => ({ id: newId(), from: 'ai', text: '', end: 'interrupted' });

export const setDraft = (draft: string) => {
  // Writing on takes back a question that was waiting to be sent.
  if (draft !== state.draft) waiting = false;
  set({ draft });
};

export function send() {
  const text = state.draft.trim();
  const conversation = find(state.current);
  const { status } = state;
  if (!text || state.writing) return;
  // There is no conversation until the history is read.
  if (!conversation) {
    waiting = true;
    return;
  }
  if (typeof status === 'object' && (!status.configured || status.allowance.remaining <= 0)) return;
  const answer = pending();
  const updated: Conversation = {
    ...conversation,
    title: conversation.turns.length ? conversation.title : titleFrom(text),
    updatedAt: Date.now(),
    turns: [...conversation.turns, { id: newId(), from: 'you', text }, answer],
  };
  set({
    draft: '',
    conversations: [updated, ...state.conversations.filter((entry) => entry !== conversation)],
  });
  void write(updated.id, answer.id);
}

/** Stops the answer being written; what has arrived is kept. */
export const stop = () => running?.abort();

export function regenerate(conversationId: string, turnId: string) {
  const turn = find(conversationId)?.turns.find((entry) => entry.id === turnId);
  if (!turn || state.writing) return;
  editTurn(conversationId, turnId, () => ({ ...pending(), id: turnId }));
  void write(conversationId, turnId, turn);
}

/** Asks again: rewrites the last answer, or answers the last question. */
export function retry(conversationId: string) {
  const conversation = find(conversationId);
  const last = conversation?.turns.at(-1);
  if (!conversation || !last || state.writing) return;
  if (last.from === 'ai') return regenerate(conversationId, last.id);
  const answer = pending();
  set({
    conversations: state.conversations.map((entry) =>
      entry === conversation ? { ...entry, turns: [...entry.turns, answer] } : entry,
    ),
  });
  void write(conversationId, answer.id);
}

export function newConversation(draft = '') {
  const empty = state.conversations.find((entry) => !entry.turns.length);
  const fresh = empty ?? blank();
  set({
    conversations: [fresh, ...state.conversations.filter((entry) => entry !== fresh)],
    current: fresh.id,
    draft,
  });
}

export function openConversation(id: string) {
  if (find(id)) set({ current: id, draft: '' });
}

export function renameConversation(id: string, title: string) {
  const name = title.trim().slice(0, 80);
  if (!name) return;
  set({
    conversations: state.conversations.map((entry) =>
      entry.id === id ? { ...entry, title: name } : entry,
    ),
  });
}

export function removeConversation(id: string) {
  if (state.writing?.conversationId === id) {
    halt();
    set({ writing: null });
  }
  const rest = state.conversations.filter((entry) => entry.id !== id);
  set({
    ...withCurrent(rest, state.current),
    ...(state.current === id ? { draft: '' } : {}),
  });
  save();
}

export const toggleLike = (conversationId: string, turnId: string) =>
  editTurn(conversationId, turnId, (turn) => ({ ...turn, liked: !turn.liked }));

export const markFeedback = (
  conversationId: string,
  turnId: string,
  feedback: NonNullable<Turn['feedback']>,
) => editTurn(conversationId, turnId, (turn) => ({ ...turn, feedback }));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useAssistant = () =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => initial,
  );

/** The month's use: `undefined` while it loads, `null` where the assistant isn't available. */
export function useAllowance(active: boolean): Allowance | null | undefined {
  const { status } = useAssistant();
  useEffect(() => {
    if (active) void refreshStatus();
  }, [active]);
  if (status === 'loading') return undefined;
  return status === 'unavailable' || !status.configured ? null : status.allowance;
}
