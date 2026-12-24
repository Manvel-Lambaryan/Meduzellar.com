import { phrases, type CallRecord } from './call-data';
import { createStore } from './store';

/**
 * The simulated call of the approved screens. One session for the whole product: it lives above
 * the routes, its time is counted from the moment it connected, and nothing here opens a
 * camera, a microphone or a connection. Real one-to-one calls stay in components/calls.
 */
export type RingState = 'calling' | 'ringing' | 'connecting' | 'no-answer' | 'declined' | 'failed';
export type Captions = 'Both' | 'Original' | 'Translated';

export type CallSession = {
  phase: 'idle' | 'setup' | 'incoming' | 'outgoing' | 'active';
  kind: 'voice' | 'ai';
  personId: string;
  ring: RingState;
  /** Epoch milliseconds; the elapsed time is always `now - connectedAt`. */
  connectedAt: number;
  minimized: boolean;
  muted: boolean;
  camera: boolean;
  sharing: boolean;
  speaker: boolean;
  weak: boolean;
  people: string[];
  captions: Captions;
  voice: boolean;
  yours: string;
  theirs: string;
  /** How many prepared phrases of the translated conversation are shown. */
  phrases: number;
  /** Who rang: decides what the history says afterwards. */
  direction: 'incoming' | 'outgoing';
  /** A meeting's own name; a one-to-one call is named after the person. */
  title: string;
  /** Translation is allowed to run; the switch of the "Live translation" panel. */
  translating: boolean;
};

const idle: CallSession = {
  phase: 'idle',
  kind: 'voice',
  personId: 'leo-kim',
  ring: 'calling',
  connectedAt: 0,
  minimized: false,
  muted: false,
  camera: false,
  sharing: false,
  speaker: false,
  weak: false,
  people: [],
  captions: 'Both',
  voice: false,
  yours: 'Armenian',
  theirs: 'English',
  phrases: 4,
  title: '',
  translating: true,
  direction: 'outgoing',
};

export const call = createStore<CallSession>('call', idle);

let timers: number[] = [];
/** Rings, retries and connects are timed; every way out of a call clears them. */
function clearTimers() {
  timers.forEach((timer) => window.clearTimeout(timer));
  timers = [];
}
const later = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms));

function connect() {
  clearTimers();
  call.set({ phase: 'active', connectedAt: Date.now(), minimized: false });
}

/** Rings the other person; the sample answers after a few seconds. */
export function startCall(personId: string, kind: CallSession['kind'] = 'voice') {
  const current = call.get();
  if (current.phase === 'active') {
    call.set({ minimized: false });
    return;
  }
  clearTimers();
  call.set({ ...idle, phase: 'outgoing', personId, kind, people: [personId] });
  later(900, () => call.set({ ring: 'ringing' }));
  later(4900, () => call.set({ ring: 'connecting' }));
  later(6100, connect);
}

/** The languages chosen in Settings for translated calls; each call can still change them. */
export const callLanguages = createStore('call-languages', {
  yours: idle.yours,
  theirs: idle.theirs,
});

/** The "Call Leo Kim" choice between a standard and a translated call. */
export function openCallSetup(personId: string) {
  if (call.get().phase === 'active') return call.set({ minimized: false });
  clearTimers();
  call.set({ ...idle, ...callLanguages.get(), phase: 'setup', personId });
}

/** The translated call of the setup screen: the other person allows it, then it rings. */
export function startTranslatedCall() {
  const current = call.get();
  if (current.phase !== 'setup') return;
  const { personId, captions, voice, yours, theirs } = current;
  startCall(personId, 'ai');
  call.set({ captions, voice, yours, theirs });
}

export function receiveCall(personId: string, kind: CallSession['kind'] = 'voice') {
  if (call.get().phase === 'active') return;
  clearTimers();
  call.set({
    ...idle,
    phase: 'incoming',
    direction: 'incoming',
    personId,
    kind,
    people: [personId],
  });
}

/** The preview choices on the calling screen stop the automatic steps. */
export function previewRing(ring: RingState) {
  clearTimers();
  call.set({ ring });
}

/** After a reload the pending ring timers are gone: the call goes on from where it stood. */
export function resumeCall() {
  const { phase, ring } = call.get();
  if (timers.length || phase !== 'outgoing') return;
  if (ring === 'calling' || ring === 'ringing' || ring === 'connecting') later(5000, connect);
}

export const acceptCall = () => connect();

/** A route the caller opens as part of starting a call; reaching it must not fold the call. */
let opening: string | null = null;
export const openingRoute = (pathname: string) => {
  opening = pathname;
};
export const takeOpeningRoute = () => {
  const route = opening;
  opening = null;
  return route;
};

/** Joins a meeting straight into the call screen, with everyone who is in it. */
export function joinMeeting(title: string, people: string[], options?: Partial<CallSession>) {
  clearTimers();
  call.set({
    ...idle,
    ...options,
    phase: 'active',
    title,
    personId: people[0] ?? 'leo-kim',
    people,
    connectedAt: Date.now(),
  });
}

/** Switches the standard call to the translated one, and back. */
export const setCallKind = (kind: CallSession['kind']) => call.set({ kind, translating: true });

export const minimizeCall = () => call.set({ minimized: true });
export const restoreCall = () => call.set({ minimized: false });

export const nextPhrase = () =>
  call.set((current) => ({ phrases: Math.min(phrases.length, current.phrases + 1) }));

/** Finished and missed calls join the history of this tab. */
export const callLog = createStore<{ added: CallRecord[] }>('call-log', { added: [] });

function note(session: CallSession) {
  if (session.title || (session.phase !== 'active' && session.phase !== 'incoming')) return;
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, '0');
  const missed = session.phase === 'incoming';
  const record: CallRecord = {
    id: `call-${now.getTime()}`,
    personId: session.personId,
    direction: missed ? 'missed' : session.direction,
    kind: session.kind,
    day: 'Today',
    time: `${two(now.getHours())}:${two(now.getMinutes())}`,
    duration: missed ? undefined : elapsed(session.connectedAt, now.getTime()),
    languages: session.kind === 'ai' ? `${session.yours} and ${session.theirs}` : undefined,
  };
  callLog.set((log) => ({ added: [record, ...log.added] }));
}

export function endCall() {
  clearTimers();
  note(call.get());
  call.set({ ...idle });
}

export const elapsed = (connectedAt: number, now: number) => {
  const seconds = Math.max(0, Math.floor((now - connectedAt) / 1000));
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const rest = `${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
  return hours ? `${hours}:${rest}` : rest;
};

export const useMissedCallNote = () => 'Missed call from Sona';
