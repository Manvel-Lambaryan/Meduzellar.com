'use client';

/**
 * Performs the actions the assistant proposes (MA-DEC-044). The API has decided an action may
 * be offered; this runs it with the same requests and controls a person uses, asks first where
 * that is required, and reports success only after seeing it. Nothing runs again by itself
 * after a reload.
 */
import type { useCalls } from '../../../components/calls/call-provider';
import { followDevice } from '../../../components/shell/preferences';
import { isTheme, type Theme } from '../../../components/theme/theme';
import { api, type ApiError } from '../../(auth)/api';
import {
  call,
  type ConversationView,
  type MessengerError,
  type PersonCard,
  type PersonView,
} from '../../chat/live/api';
import { actionOf, setActionRunner, updateAction } from './conversations';
import {
  hrefFor,
  matchPerson,
  nameMatches,
  personTools,
  type PersonRef,
  type TurnAction,
} from './targets';

export type ActionHost = {
  navigate: (href: string) => void;
  /** The browser's voice calls, where they work. */
  calls: () => ReturnType<typeof useCalls>;
  setTheme: (theme: Theme) => void;
};

let host: ActionHost | null = null;

/** The assistant page offers what actions need while it is on screen. */
export function attachActionHost(next: ActionHost) {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}

/** Profile cards shown in this page session; they are not stored. */
const cards = new Map<string, PersonCard>();
export const cardFor = (actionId: string) => cards.get(actionId);

/** Actions running now: a second click does nothing. */
const busy = new Set<string>();

type Problem = { code: string; note: string };

class Failed extends Error {
  constructor(readonly problem: Problem) {
    super(problem.code);
  }
}

class Cancelled extends Error {}

const fail = (code: string, note: string): never => {
  throw new Failed({ code, note });
};

const codeOf = (value: string | undefined) =>
  value && /^[A-Z][A-Z0-9_]{1,47}$/.test(value) ? value : 'FAILED';

function messengerFailure(error: MessengerError): never {
  const note =
    error.reason === 'PROFILE_REQUIRED'
      ? 'Set up your Messenger username in Messages first.'
      : error.reason === 'CANNOT_MESSAGE'
        ? 'You can’t message this person.'
        : error.code === 'NOT_FOUND'
          ? 'That person can’t be found.'
          : error.code === 'RATE_LIMITED'
            ? 'Too many requests. Wait a minute, then try again.'
            : error.code === 'NETWORK'
              ? 'The connection was lost.'
              : error.code === 'UNAUTHENTICATED'
                ? 'Your session has ended. Sign in again.'
                : 'Meduzellar couldn’t do this. Try again.';
  return fail(codeOf(error.reason ?? error.code), note);
}

function confirmFailure(error: ApiError): never {
  return fail(
    codeOf(error.code),
    error.code === 'ACTION_EXPIRED'
      ? 'This request expired. Ask again.'
      : error.code === 'STUDIO_FORBIDDEN'
        ? 'This action isn’t allowed now.'
        : error.code === 'NETWORK'
          ? 'The connection was lost. Nothing was done.'
          : 'Meduzellar couldn’t confirm this action. Nothing was done.',
  );
}

/** The outcome for the studio's history; the card already says what happened. */
function report(actionId: string, outcome: 'succeeded' | 'failed' | 'cancelled', code?: string) {
  void api(`/api/v1/ai/actions/${actionId}/result`, {
    body: { outcome, ...(code ? { errorCode: code } : {}) },
  });
}

type Ref = { conversationId: string; turnId: string };
type Step = { action: TurnAction; set: (change: Partial<TurnAction>) => void };

/** Runs one job for the turn's action and records how it ended. */
async function attempt(ref: Ref, job: (step: Step) => Promise<void>) {
  const action = actionOf(ref.conversationId, ref.turnId);
  if (!action || busy.has(action.id)) return;
  busy.add(action.id);
  const set = (change: Partial<TurnAction>) =>
    updateAction(ref.conversationId, ref.turnId, action.id, change);
  try {
    await job({ action, set });
  } catch (error) {
    if (error instanceof Cancelled) {
      set({ status: 'cancelled', note: undefined });
      report(action.id, 'cancelled');
    } else {
      const problem =
        error instanceof Failed
          ? error.problem
          : { code: 'FAILED', note: 'Meduzellar couldn’t do this. Try again.' };
      set({ status: 'failed', note: problem.note });
      // A refusal at confirmation is already recorded by the server.
      if (problem.code !== 'STUDIO_FORBIDDEN') report(action.id, 'failed', problem.code);
    }
  } finally {
    busy.delete(action.id);
  }
}

function succeed(step: Step, note: string | undefined, change: Partial<TurnAction> = {}) {
  step.set({ ...change, status: 'done', note });
  report(step.action.id, 'succeeded');
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Whether the browser now shows the page asked for. */
function arrived(href: string): boolean {
  const wanted = new URL(href, window.location.origin);
  const now = new URL(window.location.href);
  return (
    now.pathname === wanted.pathname &&
    now.hash === wanted.hash &&
    [...wanted.searchParams].every(([key, value]) => now.searchParams.get(key) === value)
  );
}

/** Opens a page and waits until the address shows it. False: the assistant page is gone. */
async function open(href: string): Promise<boolean> {
  const current = host;
  if (!current) return false;
  current.navigate(href);
  for (let tries = 0; tries < 80; tries += 1) {
    if (arrived(href)) {
      // Pages that keep their section in the hash read it again.
      if (href.includes('#')) window.dispatchEvent(new HashChangeEvent('hashchange'));
      return true;
    }
    await delay(100);
  }
  return fail('NAVIGATION', 'The page didn’t open.');
}

async function applyTheme(value: unknown): Promise<void> {
  const current = host;
  if (!current) return fail('UNAVAILABLE', 'The theme wasn’t changed.');
  let theme: Theme;
  if (value === 'device') {
    followDevice(true);
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'midnight' : 'light';
  } else {
    if (!isTheme(value)) return fail('INVALID', 'That theme doesn’t exist.');
    followDevice(false);
    theme = value;
  }
  current.setTheme(theme);
  for (let tries = 0; tries < 30; tries += 1) {
    if (document.documentElement.dataset.theme === theme) return;
    await delay(100);
  }
  return fail('FAILED', 'The theme wasn’t changed.');
}

/** The person's own chats, newest first; empty when they can't be read. */
async function chats(): Promise<ConversationView[]> {
  const all: ConversationView[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const result: Awaited<
      ReturnType<typeof call<{ items: ConversationView[]; nextCursor: string | null }>>
    > = await call(`conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (!result.ok) break;
    all.push(...result.data.items);
    cursor = result.data.nextCursor;
    if (!cursor) break;
  }
  return all;
}

async function searchPeople(query: string): Promise<PersonView[]> {
  const result = await call<{ items: PersonView[] }>(
    `messenger/people?q=${encodeURIComponent(query.toLowerCase())}`,
  );
  return result.ok ? result.data.items : messengerFailure(result.error);
}

const ref = ({ accountId, username, displayName }: PersonRef): PersonRef => ({
  accountId,
  username,
  displayName,
});

/** The people the name could mean: chat partners first, then Messenger's search. */
async function lookup(wanted: string): Promise<PersonRef[]> {
  const query = wanted.replace(/^@/, '').trim();
  const [mine, found] = await Promise.all([chats(), searchPeople(query)]);
  const people = [
    ...mine.map((chat) => chat.peer).filter((peer) => nameMatches(peer, query)),
    ...found,
  ];
  return [...new Map(people.map((person) => [person.accountId, ref(person)])).values()];
}

async function cardOf(person: PersonRef): Promise<PersonCard> {
  const result = await call<{ person: PersonCard }>(`messenger/people/${person.accountId}`);
  return result.ok ? result.data.person : messengerFailure(result.error);
}

async function existingChat(person: PersonRef): Promise<string | null> {
  const mine = (await chats()).find((chat) => chat.peer.accountId === person.accountId);
  return mine ? mine.id : (await cardOf(person)).conversationId;
}

/** The private chat with this person; creating it is what starting a chat by hand does. */
async function chatWith(person: PersonRef): Promise<string> {
  const result = await call<{ conversation: ConversationView }>('conversations', {
    body: { peerAccountId: person.accountId },
  });
  return result.ok ? result.data.conversation.id : messengerFailure(result.error);
}

/** Puts the text in the chat's draft, after anything already written there. */
async function addDraft(conversationId: string, text: string): Promise<void> {
  const current = await call<{ conversation: ConversationView }>(`conversations/${conversationId}`);
  if (!current.ok) return messengerFailure(current.error);
  const draft = current.data.conversation.draft;
  const written = draft?.text.trimEnd() ?? '';
  const next = written ? `${written}\n${text}` : text;
  if (next.length > 4000) {
    return fail('TOO_LONG', 'That chat already has a long draft. Send or clear it first.');
  }
  const saved = await call(`conversations/${conversationId}/draft`, {
    method: 'PUT',
    body: {
      text: next,
      ...(draft?.replyToMessageId ? { replyToMessageId: draft.replyToMessageId } : {}),
    },
  });
  if (!saved.ok) return messengerFailure(saved.error);
}

async function startCall(conversationId: string, person: PersonRef): Promise<void> {
  const calls = host?.calls();
  if (!calls) return fail('UNAVAILABLE', 'Voice calls aren’t available in this browser.');
  if (calls.view && calls.view.phase !== 'ended') {
    return fail('IN_CALL', 'You’re already in a call.');
  }
  const before = calls.view;
  calls.start(conversationId, person);
  // Up to a minute: the browser may be asking for the microphone.
  for (let tries = 0; tries < 600; tries += 1) {
    await delay(100);
    if (!host) return fail('UNVERIFIED', 'Check the call window to see whether it started.');
    const view = host.calls()?.view;
    if (!view || view === before || view.conversationId !== conversationId) continue;
    if (['ringing', 'connecting', 'connected'].includes(view.phase)) return;
    if (view.phase === 'ended') {
      if (view.endState === 'CANCELLED') throw new Cancelled();
      return fail(codeOf(view.endState ?? undefined), view.endReason ?? 'The call didn’t start.');
    }
  }
  return fail('TIMEOUT', 'The call didn’t start.');
}

/** An action about one person, once the person is known. */
async function onPerson(step: Step, person: PersonRef): Promise<void> {
  const { action } = step;
  const text = String(action.args.text ?? '');
  switch (action.tool) {
    case 'open_user_profile': {
      cards.set(action.id, await cardOf(person));
      return succeed(step, undefined, { person });
    }
    case 'open_conversation': {
      const chat = await chatWith(person);
      if (!(await open(`/chat/${chat}`))) return step.set({ status: 'idle', person });
      return succeed(step, `Your chat with ${person.displayName} is open.`, { person });
    }
    case 'prepare_message': {
      const chat = await chatWith(person);
      await addDraft(chat, text);
      // The draft is saved whether or not the chat then opens.
      const opened = await open(`/chat/${chat}`).catch(() => false);
      return succeed(
        step,
        `The draft ${opened ? 'is' : 'is saved'} in your chat with ${person.displayName}. It isn’t sent.`,
        { person },
      );
    }
    case 'send_message': {
      const chat = await chatWith(person);
      const sent = await call(`conversations/${chat}/messages`, {
        body: { clientMessageId: crypto.randomUUID(), text },
      });
      if (!sent.ok) {
        if (sent.status === 0) {
          return fail('NETWORK', 'The connection was lost. Check Messages before sending again.');
        }
        return messengerFailure(sent.error);
      }
      return succeed(step, `Sent to ${person.displayName}.`, { person });
    }
    case 'initiate_call': {
      await startCall(await chatWith(person), person);
      return succeed(step, `Calling ${person.displayName}.`, { person });
    }
    default:
      return fail('UNKNOWN', 'Meduzellar doesn’t know this action.');
  }
}

/** Asks first when required: sending, calling, or starting a chat the other person will see. */
async function withPerson(step: Step, person: PersonRef): Promise<void> {
  const { action } = step;
  const newChat =
    (action.mayStartChat || action.tool === 'send_message' || action.tool === 'initiate_call') &&
    (await existingChat(person)) === null;
  if (action.confirm || (action.mayStartChat && newChat)) {
    return step.set({ status: 'confirm', person, newChat, people: undefined });
  }
  step.set({ person, people: undefined });
  await onPerson(step, person);
}

/** An action that isn't about a person. */
async function perform(step: Step): Promise<void> {
  const { action } = step;
  if (action.tool === 'change_theme') {
    await applyTheme(action.args.theme);
    return succeed(step, 'The theme has changed.');
  }
  const href = hrefFor(action.tool, action.args);
  if (!href) return fail('INVALID', 'Meduzellar doesn’t know this page.');
  if (!(await open(href))) return step.set({ status: 'idle' });
  succeed(step, undefined);
}

/** Starts an action: navigation and other low-risk ones run at once; others ask first. */
export function startAction(conversationId: string, turnId: string) {
  return attempt({ conversationId, turnId }, async (step) => {
    const { action } = step;
    const waiting = action.status === 'new' || action.status === 'idle';
    // What was cut off may be opened again; sending and calling are never repeated.
    if (!waiting && !(action.status === 'interrupted' && action.risk === 'low')) return;
    if (!host) return step.set({ status: 'idle' });
    if (action.tool === 'initiate_call' && !host.calls()) {
      return fail('UNAVAILABLE', 'Voice calls aren’t available in this browser.');
    }
    step.set({ status: 'running', note: undefined, people: undefined });
    if (action.tool === 'search_people') {
      const query = String(action.args.query ?? '');
      const people = (await searchPeople(query)).slice(0, 8).map(ref);
      return succeed(step, people.length ? undefined : `No one was found for “${query}”.`, {
        people,
      });
    }
    if (personTools.has(action.tool)) {
      const wanted = String(action.args.person ?? '');
      const match = matchPerson(await lookup(wanted), wanted);
      if ('none' in match) return fail('NOT_FOUND', `No one called “${wanted}” was found.`);
      if ('choose' in match) return step.set({ status: 'choose', people: match.choose });
      return withPerson(step, match.person);
    }
    if (action.confirm) return step.set({ status: 'confirm' });
    await perform(step);
  });
}

/** The person said yes. */
export function confirmAction(conversationId: string, turnId: string) {
  return attempt({ conversationId, turnId }, async (step) => {
    const { action } = step;
    if (action.status !== 'confirm') return;
    step.set({ status: 'running' });
    if (action.confirm) {
      const result = await api(`/api/v1/ai/actions/${action.id}/confirm`, { method: 'POST' });
      if (!result.ok) return confirmFailure(result.error);
    }
    if (action.person) await onPerson(step, action.person);
    else await perform(step);
  });
}

export function cancelAction(conversationId: string, turnId: string) {
  return attempt({ conversationId, turnId }, async ({ action }) => {
    if (['idle', 'confirm', 'choose'].includes(action.status)) throw new Cancelled();
  });
}

/** The person said who they meant. */
export function choosePerson(conversationId: string, turnId: string, person: PersonRef) {
  return attempt({ conversationId, turnId }, async (step) => {
    if (step.action.status !== 'choose') return;
    step.set({ status: 'running', people: undefined });
    await withPerson(step, person);
  });
}

/** "Message" on a search result or profile: the person's own click starts the chat. */
export async function openChatWith(person: PersonRef): Promise<string | null> {
  try {
    const chat = await chatWith(person);
    await open(`/chat/${chat}`);
    return null;
  } catch (error) {
    return error instanceof Failed ? error.problem.note : 'The chat couldn’t be opened.';
  }
}

/** Reads a shown profile again after a reload. */
export async function showProfile(actionId: string, person: PersonRef): Promise<boolean> {
  try {
    cards.set(actionId, await cardOf(person));
    return true;
  } catch {
    return false;
  }
}

setActionRunner((conversationId, turnId) => void startAction(conversationId, turnId));
