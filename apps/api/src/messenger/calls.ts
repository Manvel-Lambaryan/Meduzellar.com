import { createHmac } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Principal } from '../identity/access.js';
import { b64, newToken, sha256, uuidv7 } from '../identity/crypto.js';
import { MessengerError } from './errors.js';
import type { MessengerLimits } from './limits.js';
import type { CallRecordView, MessengerService, PersonView } from './messenger.service.js';
import type { MessengerStore } from './store.js';

/**
 * One-to-one voice calls (MA-DEC-036). Audio flows browser to browser over WebRTC; this
 * server only authorizes and relays signaling between the two sockets bound to a call, and
 * keeps the call's state:
 *
 *   RINGING ──accept──▶ CONNECTING ──media up──▶ CONNECTED (⇄ reconnecting)
 *      │                    │                         │
 *      ├ decline: DECLINED  ├ timeout/failure: FAILED ├ hang-up, peer gone: ENDED
 *      ├ cancel: CANCELLED  └ hang-up: ENDED          └ failure after media: ENDED
 *      ├ no answer: MISSED
 *      └ callee busy: BUSY (recorded at once)
 *
 * The active state lives in Redis and every transition is one atomic script (compare and
 * set on the state), so two tabs, two instances or a late event can never both win. Redis
 * errors fail closed: nothing is started or relayed without it. PostgreSQL keeps the call's
 * metadata and the timeline gets one CALL entry when it ends. No audio, SDP or ICE is stored.
 */

export type ActiveState = 'RINGING' | 'CONNECTING' | 'CONNECTED';
export type FinalState = CallRecordView['status'];

export const callTimeouts = {
  /** Unanswered after this: MISSED. */
  ringingMs: 45_000,
  /** Accepted but no media after this: FAILED. */
  connectingMs: 30_000,
  /** A participant's call socket gone this long: the call ends. */
  goneMs: 30_000,
  /** Hard cap for one call. */
  maxMs: 4 * 60 * 60_000,
};

const ttlSeconds = 5 * 60 * 60;
const prefix = 'mz:call:';

type Side = 'caller' | 'callee';

export type ActiveCall = {
  id: string;
  conversationId: string;
  caller: PersonView;
  callee: PersonView;
  state: ActiveState;
  callerSocket: string;
  calleeSocket: string | null;
  /** Hashes of each side's resume token: only the bound tab can take its call back. */
  callerResume: string;
  calleeResume: string | null;
  createdAt: number;
  acceptedAt: number | null;
  connectedAt: number | null;
  reconnecting: boolean;
  callerGone: number | null;
  calleeGone: number | null;
};

/** Where call events go: one socket, or every call socket of an account (all its tabs). */
export interface CallSink {
  toSocket(socketId: string, event: string, payload: unknown): void;
  toCallSockets(accountId: string, event: string, payload: unknown): void;
  hasCallSockets(accountId: string): Promise<boolean>;
}

/** ICE servers handed to a signed-in caller: STUN, and TURN with short-lived credentials. */
export type CallsConfig = {
  stunUrls: readonly string[];
  turnUrls: readonly string[];
  /** coturn `use-auth-secret` shared secret; credentials expire after an hour. */
  turnSecret: string | null;
};

const iceUrl = /^(stun|stuns|turn|turns):[A-Za-z0-9.:[\]_-]+(\?transport=(udp|tcp))?$/;

function urls(raw: string | undefined, fallback: readonly string[]): string[] {
  if (raw === undefined || raw.trim() === '') return [...fallback];
  if (raw.trim() === 'none') return [];
  const list = raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  for (const url of list) if (!iceUrl.test(url)) throw new Error('Invalid ICE server URL');
  return list;
}

/**
 * Voice calls are development only (MA-DEC-036): off in production until a persistent socket
 * host and a TURN server are decided. `MESSENGER_CALLS=0` turns them off locally too.
 */
export function readCallsConfig(
  env: Record<string, string | undefined>,
  production: boolean,
): CallsConfig | null {
  if (production || env.MESSENGER_CALLS === '0') return null;
  const turnUrls = urls(env.MESSENGER_TURN_URLS, []);
  const turnSecret = env.MESSENGER_TURN_SECRET ?? '';
  if (turnUrls.length && turnSecret.length < 32)
    throw new Error('MESSENGER_TURN_URLS needs MESSENGER_TURN_SECRET (at least 32 characters)');
  return {
    // A public STUN server only tells a browser its own public address; no media passes it.
    stunUrls: urls(env.MESSENGER_STUN_URLS, ['stun:stun.l.google.com:19302']),
    turnUrls,
    turnSecret: turnUrls.length ? turnSecret : null,
  };
}

export type IceServer = { urls: string[]; username?: string; credential?: string };

export function iceServersFor(config: CallsConfig, accountId: string, now = Date.now()) {
  const servers: IceServer[] = [];
  if (config.stunUrls.length) servers.push({ urls: [...config.stunUrls] });
  if (config.turnUrls.length && config.turnSecret) {
    const username = `${Math.floor(now / 1000) + 3600}:${accountId}`;
    const credential = createHmac('sha1', config.turnSecret).update(username).digest('base64');
    servers.push({ urls: [...config.turnUrls], username, credential });
  }
  return servers;
}

// ─── Redis scripts: each transition is all-or-nothing ────────────────────────────────────

/** Starts a call if neither side is in one. A busy key whose call is gone is stale. */
const beginScript = `
local function busy(key)
  local id = redis.call('GET', key)
  if id and redis.call('EXISTS', ARGV[4] .. id) == 0 then
    redis.call('DEL', key)
    return nil
  end
  return id
end
local mine = busy(KEYS[1])
if mine then return {'SELF_BUSY', mine} end
local theirs = busy(KEYS[2])
if theirs then return {'PEER_BUSY', theirs} end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
redis.call('SET', KEYS[3], ARGV[2], 'EX', ARGV[3])
redis.call('SADD', KEYS[4], ARGV[1])
return {'OK', ARGV[1]}
`;

/** Compare and set: applies the patch only when the state is one of the allowed ones. */
const updateScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local call = cjson.decode(raw)
if not string.find(',' .. ARGV[1] .. ',', ',' .. call.state .. ',', 1, true) then return false end
for key, value in pairs(cjson.decode(ARGV[2])) do call[key] = value end
local out = cjson.encode(call)
redis.call('SET', KEYS[1], out, 'KEEPTTL')
return out
`;

/** Ends a call once: removes it and both busy keys (only if they still name this call). */
const finishScript = `
local raw = redis.call('GET', KEYS[1])
if not raw then return false end
local call = cjson.decode(raw)
if not string.find(',' .. ARGV[1] .. ',', ',' .. call.state .. ',', 1, true) then return false end
redis.call('DEL', KEYS[1])
for _, side in ipairs({call.caller.accountId, call.callee.accountId}) do
  local key = ARGV[3] .. side
  if redis.call('GET', key) == ARGV[2] then redis.call('DEL', key) end
end
redis.call('SREM', KEYS[2], ARGV[2])
return raw
`;

const callKey = (id: string) => `${prefix}${id}`;
const busyKey = (accountId: string) => `${prefix}busy:${accountId}`;
const activeKey = `${prefix}active`;
const hash = (token: string) => b64(sha256(token));

/** Never `undefined` in JSON: cjson would drop the key and a later patch could not clear it. */
function encode(call: ActiveCall): string {
  return JSON.stringify(call);
}

function decode(raw: string | null): ActiveCall | null {
  if (!raw) return null;
  const value = JSON.parse(raw) as ActiveCall;
  // cjson writes an empty Lua table as {}; nothing here is ever an empty array.
  return value;
}

export type InviteResult =
  | { state: 'RINGING'; callId: string; resumeToken: string; callee: PersonView; ringUntil: number }
  | { state: 'MISSED' | 'BUSY'; callId: string; reason: 'OFFLINE' | 'BUSY'; callee: PersonView }
  | { state: 'GLARE'; callId: string };

export class CallService {
  private sink: CallSink | null = null;

  constructor(
    private readonly redis: Redis,
    private readonly store: MessengerStore,
    private readonly messenger: MessengerService,
    private readonly limits: MessengerLimits,
    readonly config: CallsConfig,
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  attach(sink: CallSink): void {
    this.sink = sink;
  }

  private get out(): CallSink {
    if (!this.sink) throw new MessengerError('DEPENDENCY_UNAVAILABLE');
    return this.sink;
  }

  /** Redis is required for every call operation: on any error, refuse (fail closed). */
  private async redisCall<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof MessengerError) throw error;
      throw new MessengerError('DEPENDENCY_UNAVAILABLE');
    }
  }

  async get(callId: string): Promise<ActiveCall | null> {
    return decode(await this.redisCall(() => this.redis.get(callKey(callId))));
  }

  private async update(
    callId: string,
    allowed: readonly ActiveState[],
    patch: Partial<ActiveCall>,
  ): Promise<ActiveCall | null> {
    const raw = await this.redisCall(
      () =>
        this.redis.eval(
          updateScript,
          1,
          callKey(callId),
          allowed.join(','),
          JSON.stringify(patch),
        ) as Promise<string | null>,
    );
    return decode(raw);
  }

  private sideOf(call: ActiveCall, accountId: string): Side | null {
    if (call.caller.accountId === accountId) return 'caller';
    if (call.callee.accountId === accountId) return 'callee';
    return null;
  }

  /** The participant's call if the socket is the one bound to it (the tab in the call). */
  private async bound(principal: Principal, socketId: string, callId: string) {
    const call = await this.get(callId);
    const side = call && this.sideOf(call, principal.accountId);
    if (!call || !side) throw new MessengerError('NOT_FOUND');
    const socket = side === 'caller' ? call.callerSocket : call.calleeSocket;
    if (socket !== socketId) throw new MessengerError('NOT_FOUND');
    return { call, side };
  }

  // ─── lifecycle ────────────────────────────────────────────────────────────────────────

  async invite(principal: Principal, socketId: string, conversationId: string) {
    await this.limits.consume('call', principal.accountId);
    await this.limits.consume('callHour', principal.accountId);
    const { caller, callee } = await this.messenger.callParties(principal, conversationId);
    const id = uuidv7();
    const now = Date.now();

    // Nobody to ring: recorded as a missed call at once.
    if (!(await this.redisCall(() => this.out.hasCallSockets(callee.accountId)))) {
      await this.insertRow(id, conversationId, caller.accountId, callee.accountId, 'MISSED');
      await this.history({ id, conversationId, caller, callee, connectedAt: null }, 'MISSED', now);
      return { state: 'MISSED', callId: id, reason: 'OFFLINE', callee } satisfies InviteResult;
    }

    const resumeToken = newToken();
    const call: ActiveCall = {
      id,
      conversationId,
      caller,
      callee,
      state: 'RINGING',
      callerSocket: socketId,
      calleeSocket: null,
      callerResume: hash(resumeToken),
      calleeResume: null,
      createdAt: now,
      acceptedAt: null,
      connectedAt: null,
      reconnecting: false,
      callerGone: null,
      calleeGone: null,
    };
    const [outcome, existing] = await this.redisCall(
      () =>
        this.redis.eval(
          beginScript,
          4,
          busyKey(caller.accountId),
          busyKey(callee.accountId),
          callKey(id),
          activeKey,
          id,
          encode(call),
          String(ttlSeconds),
          prefix,
        ) as Promise<[string, string]>,
    );
    if (outcome === 'SELF_BUSY' || outcome === 'PEER_BUSY') {
      // Both called each other at the same moment: the other call is ringing for this person.
      // (Its busy keys name both of them, so this shows up as this person's own busy key.)
      const other = await this.get(existing);
      if (
        other?.state === 'RINGING' &&
        other.caller.accountId === callee.accountId &&
        other.callee.accountId === caller.accountId
      )
        return { state: 'GLARE', callId: other.id } satisfies InviteResult;
    }
    if (outcome === 'SELF_BUSY') throw new MessengerError('STATE_CONFLICT', 'ALREADY_IN_CALL');
    if (outcome === 'PEER_BUSY') {
      await this.insertRow(id, conversationId, caller.accountId, callee.accountId, 'BUSY');
      await this.history({ id, conversationId, caller, callee, connectedAt: null }, 'BUSY', now);
      return { state: 'BUSY', callId: id, reason: 'BUSY', callee } satisfies InviteResult;
    }

    try {
      await this.insertRow(id, conversationId, caller.accountId, callee.accountId, 'RINGING');
    } catch (error) {
      await this.finishRedis(id, ['RINGING']).catch(() => null);
      throw error;
    }
    // A block committed after the check above may have looked for a call before this one
    // existed. Looking again now, one of the two is certain to see the other.
    if (await this.messenger.closedBetween(null, caller.accountId, callee.accountId)) {
      await this.finish(id, ['RINGING'], 'CANCELLED');
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');
    }
    this.out.toCallSockets(callee.accountId, 'call.incoming', this.incoming(call));
    return {
      state: 'RINGING',
      callId: id,
      resumeToken,
      callee,
      ringUntil: now + callTimeouts.ringingMs,
    } satisfies InviteResult;
  }

  private incoming(call: ActiveCall) {
    return {
      callId: call.id,
      conversationId: call.conversationId,
      caller: call.caller,
      ringUntil: call.createdAt + callTimeouts.ringingMs,
    };
  }

  /** A call socket that connects while a call rings for its account rings too. */
  async replayRinging(accountId: string, socketId: string): Promise<void> {
    const callId = await this.redis.get(busyKey(accountId)).catch(() => null);
    const call = callId ? await this.get(callId).catch(() => null) : null;
    if (call?.state === 'RINGING' && call.callee.accountId === accountId)
      this.out.toSocket(socketId, 'call.incoming', this.incoming(call));
  }

  /** The callee answers on this tab; every other tab of theirs stops ringing. */
  async accept(principal: Principal, socketId: string, callId: string) {
    const call = await this.get(callId);
    if (!call || call.callee.accountId !== principal.accountId)
      throw new MessengerError('NOT_FOUND');
    // Blocks and account state are checked again at the moment of answering.
    try {
      await this.messenger.callParties(principal, call.conversationId);
    } catch (error) {
      await this.finish(callId, ['RINGING'], 'DECLINED');
      throw error;
    }
    const resumeToken = newToken();
    const now = Date.now();
    const accepted = await this.update(callId, ['RINGING'], {
      state: 'CONNECTING',
      calleeSocket: socketId,
      calleeResume: hash(resumeToken),
      acceptedAt: now,
    });
    if (!accepted) throw new MessengerError('STATE_CONFLICT', 'CALL_ENDED');
    await this.store
      .tx((tx) =>
        tx.call.update({
          where: { id: callId },
          data: { state: 'CONNECTING', answeredAt: new Date(now) },
        }),
      )
      .catch(this.onError);
    this.out.toSocket(accepted.callerSocket, 'call.accepted', { callId });
    this.out.toCallSockets(principal.accountId, 'call.taken', { callId, socketId });
    return {
      callId,
      resumeToken,
      caller: accepted.caller,
      conversationId: accepted.conversationId,
    };
  }

  /**
   * Leaves a call, whatever its stage: the caller cancels a ringing call, the callee
   * declines it (from any of their tabs), and either bound tab hangs up an answered one.
   */
  async leave(principal: Principal, socketId: string, callId: string) {
    const call = await this.get(callId);
    const side = call && this.sideOf(call, principal.accountId);
    if (!call || !side) throw new MessengerError('NOT_FOUND');
    if (call.state === 'RINGING') {
      if (side === 'caller' && call.callerSocket !== socketId)
        throw new MessengerError('NOT_FOUND');
      await this.finish(callId, ['RINGING'], side === 'caller' ? 'CANCELLED' : 'DECLINED');
      return;
    }
    if ((side === 'caller' ? call.callerSocket : call.calleeSocket) !== socketId)
      throw new MessengerError('NOT_FOUND');
    await this.finish(callId, ['CONNECTING', 'CONNECTED'], 'ENDED');
  }

  /** What a bound tab's peer connection reports. Only "connected" starts the call's clock. */
  async media(
    principal: Principal,
    socketId: string,
    callId: string,
    state: 'connected' | 'reconnecting' | 'failed',
  ) {
    const { call, side } = await this.bound(principal, socketId, callId);
    const other = side === 'caller' ? call.calleeSocket : call.callerSocket;
    if (state === 'failed') {
      await this.finish(callId, ['CONNECTING', 'CONNECTED'], call.connectedAt ? 'ENDED' : 'FAILED');
      return;
    }
    if (state === 'reconnecting') {
      const changed = await this.update(callId, ['CONNECTED'], { reconnecting: true });
      if (changed && other)
        this.out.toSocket(other, 'call.state', { callId, state: 'RECONNECTING' });
      return;
    }
    const connectedAt = call.connectedAt ?? Date.now();
    const changed = await this.update(callId, ['CONNECTING', 'CONNECTED'], {
      state: 'CONNECTED',
      connectedAt,
      reconnecting: false,
    });
    if (!changed) return;
    if (!call.connectedAt)
      await this.store
        .tx((tx) =>
          tx.call.update({
            where: { id: callId },
            data: { state: 'CONNECTED', connectedAt: new Date(connectedAt) },
          }),
        )
        .catch(this.onError);
    for (const socket of [changed.callerSocket, changed.calleeSocket])
      if (socket)
        this.out.toSocket(socket, 'call.state', { callId, state: 'CONNECTED', connectedAt });
  }

  /**
   * SDP and ICE, relayed only between the two sockets bound to an answered call. Nothing
   * is stored. The payload was validated by the gateway.
   */
  async signal(principal: Principal, socketId: string, callId: string, signal: unknown) {
    const { call, side } = await this.bound(principal, socketId, callId);
    if (call.state === 'RINGING') throw new MessengerError('STATE_CONFLICT', 'NOT_ANSWERED');
    const other = side === 'caller' ? call.calleeSocket : call.callerSocket;
    if (other) this.out.toSocket(other, 'call.signal', { callId, signal });
  }

  /** A bound tab whose socket reconnected takes its call back with its resume token. */
  async resume(principal: Principal, socketId: string, callId: string, token: string) {
    const call = await this.get(callId);
    const side = call && this.sideOf(call, principal.accountId);
    const expected = side === 'caller' ? call?.callerResume : call?.calleeResume;
    if (!call || !side || !expected || expected !== hash(token))
      throw new MessengerError('NOT_FOUND');
    const patch: Partial<ActiveCall> =
      side === 'caller'
        ? { callerSocket: socketId, callerGone: null }
        : { calleeSocket: socketId, calleeGone: null };
    const changed = await this.update(callId, ['RINGING', 'CONNECTING', 'CONNECTED'], patch);
    if (!changed) throw new MessengerError('STATE_CONFLICT', 'CALL_ENDED');
    const other = side === 'caller' ? changed.calleeSocket : changed.callerSocket;
    if (other) this.out.toSocket(other, 'call.state', { callId, state: 'PEER_BACK' });
    return { state: changed.state, connectedAt: changed.connectedAt };
  }

  /** A call socket closed. A ringing caller's tab cancels; a bound tab gets a grace period. */
  async socketGone(accountId: string, socketId: string): Promise<void> {
    const callId = await this.redis.get(busyKey(accountId));
    const call = callId ? await this.get(callId) : null;
    if (!call) return;
    const side = this.sideOf(call, accountId);
    if (side === 'caller' && call.callerSocket === socketId && call.state === 'RINGING') {
      await this.finish(call.id, ['RINGING'], 'CANCELLED');
      return;
    }
    const bound = side === 'caller' ? call.callerSocket : call.calleeSocket;
    if (!side || bound !== socketId) return;
    const changed = await this.update(
      call.id,
      ['CONNECTING', 'CONNECTED'],
      side === 'caller' ? { callerGone: Date.now() } : { calleeGone: Date.now() },
    );
    const other = side === 'caller' ? call.calleeSocket : call.callerSocket;
    if (changed && other)
      this.out.toSocket(other, 'call.state', { callId: call.id, state: 'PEER_AWAY' });
  }

  /** A block between two people ends a call between them at once. */
  async endBetween(accountIds: readonly string[]): Promise<void> {
    for (const accountId of accountIds) {
      // A failed read is not "no call": the caller of this decides about a retry.
      const callId = await this.redis.get(busyKey(accountId));
      const call = callId ? await this.get(callId) : null;
      if (
        call &&
        accountIds.includes(call.caller.accountId) &&
        accountIds.includes(call.callee.accountId)
      )
        await this.finish(
          call.id,
          ['RINGING', 'CONNECTING', 'CONNECTED'],
          call.state === 'RINGING' ? 'CANCELLED' : 'ENDED',
        );
    }
  }

  /** Timeouts, on every instance; the atomic finish lets only one of them act. */
  async sweep(now = Date.now()): Promise<void> {
    const ids = await this.redis.smembers(activeKey);
    for (const id of ids) {
      const call = await this.get(id);
      if (!call) {
        await this.redis.srem(activeKey, id);
        continue;
      }
      if (call.state === 'RINGING' && now - call.createdAt > callTimeouts.ringingMs)
        await this.finish(id, ['RINGING'], 'MISSED');
      else if (
        call.state === 'CONNECTING' &&
        now - (call.acceptedAt ?? call.createdAt) > callTimeouts.connectingMs
      )
        await this.finish(id, ['CONNECTING'], 'FAILED');
      else if (
        call.state !== 'RINGING' &&
        [call.callerGone, call.calleeGone].some((gone) => gone && now - gone > callTimeouts.goneMs)
      )
        await this.finish(id, ['CONNECTING', 'CONNECTED'], call.connectedAt ? 'ENDED' : 'FAILED');
      else if (now - call.createdAt > callTimeouts.maxMs)
        await this.finish(id, ['RINGING', 'CONNECTING', 'CONNECTED'], 'ENDED');
    }
  }

  /** Calls a crashed instance left open in PostgreSQL (their Redis state expired). */
  async sweepOrphans(): Promise<number> {
    const cutoff = new Date(Date.now() - ttlSeconds * 1000);
    const result = await this.store.tx((tx) =>
      tx.call.updateMany({
        where: { endedAt: null, createdAt: { lt: cutoff } },
        data: { state: 'FAILED', endedAt: new Date() },
      }),
    );
    return result.count;
  }

  private finishRedis(callId: string, allowed: readonly ActiveState[]) {
    return this.redisCall(
      () =>
        this.redis.eval(
          finishScript,
          2,
          callKey(callId),
          activeKey,
          allowed.join(','),
          callId,
          `${prefix}busy:`,
        ) as Promise<string | null>,
    ).then(decode);
  }

  /**
   * The one place a call ends: atomically in Redis (only the first caller wins), then the
   * metadata, the timeline entry, and the final state to every tab of both people.
   */
  async finish(callId: string, allowed: readonly ActiveState[], state: FinalState) {
    const call = await this.finishRedis(callId, allowed);
    if (!call) return null;
    const now = Date.now();
    const durationMs = call.connectedAt ? now - call.connectedAt : 0;
    const ended = { callId, state, durationMs };
    for (const accountId of [call.caller.accountId, call.callee.accountId])
      this.out.toCallSockets(accountId, 'call.ended', ended);
    await this.store
      .tx((tx) =>
        tx.call.update({ where: { id: callId }, data: { state, endedAt: new Date(now) } }),
      )
      .catch(this.onError);
    await this.history(call, state, now).catch(this.onError);
    return ended;
  }

  private insertRow(
    id: string,
    conversationId: string,
    callerAccountId: string,
    calleeAccountId: string,
    state: 'RINGING' | 'MISSED' | 'BUSY',
  ) {
    const final = state !== 'RINGING';
    return this.store.tx((tx) =>
      tx.call.create({
        data: {
          id,
          conversationId,
          callerAccountId,
          calleeAccountId,
          state,
          ...(final ? { endedAt: new Date() } : {}),
        },
      }),
    );
  }

  private history(
    call: Pick<ActiveCall, 'id' | 'conversationId' | 'caller' | 'callee' | 'connectedAt'>,
    state: FinalState,
    now: number,
  ) {
    return this.messenger.recordCall({
      id: call.id,
      conversationId: call.conversationId,
      callerAccountId: call.caller.accountId,
      calleeAccountId: call.callee.accountId,
      status: state,
      durationMs: call.connectedAt ? now - call.connectedAt : 0,
    });
  }
}
