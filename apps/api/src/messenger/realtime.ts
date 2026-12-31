import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import type { INestApplicationContext } from '@nestjs/common';
import { Inject, Logger, type OnModuleDestroy, Optional } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import type { Server, ServerOptions, Socket } from 'socket.io';
import type { IdentityAccess, Principal } from '../identity/access.js';
import { b64, newToken, sha256 } from '../identity/crypto.js';
import { MessengerRoute } from '../security.js';
import type { CallService, CallSink } from './calls.js';
import { MessengerError } from './errors.js';
import type { MessengerConfig } from './messenger.config.js';
import type { MessengerService, PresenceReader } from './messenger.service.js';
import type { RealtimeSink } from './relay.js';
import { schemas } from './rules.js';
import type { z } from 'zod';

export const MESSENGER_REDIS = Symbol('MESSENGER_REDIS');
export const MESSENGER_SERVICE = Symbol('MESSENGER_SERVICE');
export const MESSENGER_ACCESS = Symbol('MESSENGER_ACCESS');
export const SOCKET_TICKETS = Symbol('SOCKET_TICKETS');
export const PRESENCE = Symbol('PRESENCE');
export const CALLS = Symbol('CALLS');

/** Socket.IO endpoint path on the API's own HTTP server. */
export const socketPath = '/api/v1/messenger/socket';

/** Server-to-server event (Redis adapter) that drops pending typing lookups after a block. */
const forgetTypingEvent = 'mz:typing-forget';

const log = new Logger('Messenger');

/**
 * Short-lived, single-use socket credentials (60 s). Issued over the same-origin cookie API,
 * so the browser never sends its session cookie to the socket server, and a page on another
 * site cannot open an authenticated socket (no ambient credential: cross-site WebSocket
 * hijacking has nothing to ride on). Stored hashed in Redis; consumed with GETDEL.
 */
export class SocketTickets {
  constructor(private readonly redis: Redis) {}

  private key(ticket: string): string {
    return `mz:msg:ticket:${b64(sha256(ticket))}`;
  }

  async issue(principal: Principal): Promise<{ ticket: string; expiresAt: string }> {
    const ticket = newToken();
    await this.redis.set(this.key(ticket), JSON.stringify(principal), 'EX', 60);
    return { ticket, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  }

  async consume(ticket: unknown): Promise<Principal | null> {
    if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) return null;
    const raw = await this.redis.getdel(this.key(ticket));
    if (!raw) return null;
    const value = JSON.parse(raw) as Principal;
    return typeof value.accountId === 'string' && typeof value.sessionId === 'string'
      ? value
      : null;
  }
}

/**
 * Presence in Redis: one sorted set per account, a member per open socket, scored by its
 * expiry. Online = any unexpired socket, on any instance. Sockets of a crashed instance
 * expire by themselves (60 s). Never stored in PostgreSQL; typing leases expire after six seconds.
 */
export class Presence implements PresenceReader {
  static readonly ttlMs = 60_000;

  constructor(private readonly redis: Redis) {}

  /** Serialize the account-wide transition through enqueue without holding a
   * database connection. Never enqueue past the conservative local deadline.
   * Both mutation and release compare ownership, including after a timeout. */
  async coordinateTyping(
    account: string,
    conversation: string,
    socket: string,
    run: (change: (start: boolean) => Promise<boolean>, current: () => boolean) => Promise<void>,
  ): Promise<void> {
    const key = 'mz:msg:typing:' + account + ':' + conversation;
    const lock = key + ':owner';
    const owner = randomUUID();
    for (const wait of [0, 15, 30, 60, 120]) {
      if (wait) await pause(wait);
      const until = performance.now() + 4000;
      if (!(await this.redis.set(lock, owner, 'PX', 5000, 'NX'))) continue;
      const current = () => performance.now() < until;
      try {
        if (current())
          await run((start) => this.typing(account, conversation, socket, start, owner), current);
      } finally {
        await this.redis.eval(
          "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
          1,
          lock,
          owner,
        );
      }
      return;
    }
    // A busy coordinator drops this ephemeral update. Socket leases expire independently.
  }

  /** Redis time keeps expiry independent of gateway clock skew. Stops never
   * refresh another socket's TTL or cause a new positive announcement. */
  private async typing(
    account: string,
    conversation: string,
    socket: string,
    start: boolean,
    owner: string,
  ): Promise<boolean> {
    const count = await this.redis.eval(
      `
      if redis.call('GET',KEYS[2])~=ARGV[3] then return -1 end
      local t=redis.call('TIME')
      local now=t[1]*1000+math.floor(t[2]/1000)
      redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now)
      if ARGV[2]=='1' then
        if redis.call('ZCARD',KEYS[1])>=128 and not redis.call('ZSCORE',KEYS[1],ARGV[1]) then return -1 end
        redis.call('ZADD',KEYS[1],now+6000,ARGV[1])
        redis.call('PEXPIRE',KEYS[1],6000)
      else
        redis.call('ZREM',KEYS[1],ARGV[1])
      end
      return redis.call('ZCARD',KEYS[1])
    `,
      2,
      `mz:msg:typing:${account}:${conversation}`,
      `mz:msg:typing:${account}:${conversation}:owner`,
      socket,
      start ? '1' : '0',
      owner,
    );
    if (typeof count !== 'number' || count < 0) throw new Error('Typing unavailable');
    return count > 0;
  }

  private key(accountId: string): string {
    return `mz:msg:presence:${accountId}`;
  }

  /** Adds a socket; true when the account was offline before (it just came online). */
  async connect(accountId: string, socketId: string): Promise<boolean> {
    const now = Date.now();
    const key = this.key(accountId);
    const [, before] = (await this.redis
      .multi()
      .zremrangebyscore(key, '-inf', now)
      .zcount(key, now, '+inf')
      .zadd(key, now + Presence.ttlMs, socketId)
      .pexpire(key, Presence.ttlMs * 2)
      .exec()) as Array<[Error | null, unknown]>;
    return Number(before?.[1] ?? 0) === 0;
  }

  async refresh(entries: Array<{ accountId: string; socketId: string }>): Promise<void> {
    if (!entries.length) return;
    const expiry = Date.now() + Presence.ttlMs;
    const pipeline = this.redis.pipeline();
    for (const { accountId, socketId } of entries) {
      pipeline.zadd(this.key(accountId), expiry, socketId);
      pipeline.pexpire(this.key(accountId), Presence.ttlMs * 2);
    }
    await pipeline.exec();
  }

  /** Removes a socket; true when no other socket of the account is left (it went offline). */
  async disconnect(accountId: string, socketId: string): Promise<boolean> {
    const now = Date.now();
    const key = this.key(accountId);
    const [, , left] = (await this.redis
      .multi()
      .zrem(key, socketId)
      .zremrangebyscore(key, '-inf', now)
      .zcount(key, now, '+inf')
      .exec()) as Array<[Error | null, unknown]>;
    return Number(left?.[1] ?? 0) === 0;
  }

  async online(ids: readonly string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const now = Date.now();
    const pipeline = this.redis.pipeline();
    for (const id of ids) pipeline.zcount(this.key(id), now, '+inf');
    try {
      const results = (await pipeline.exec()) ?? [];
      return new Set(ids.filter((_, index) => Number(results[index]?.[1] ?? 0) > 0));
    } catch {
      return new Set();
    }
  }
}

type SocketData = {
  accountId: string;
  sessionId: string;
  /**
   * `calls` (MA-DEC-036): the separate socket every signed-in tab keeps for voice calls. It
   * joins only `calls:<account>` and `session:<id>`, never counts as presence, and gets no
   * message events; the Messenger socket gets no call events.
   */
  purpose: 'messages' | 'calls';
  /** Call signaling messages in the current window (flood control). */
  signals: { windowStart: number; count: number };
  /** Typing events in the current window (simple per-socket flood control). */
  typing: { windowStart: number; count: number };
  /** Only the latest in-flight lookup may publish. */
  targets: Map<string, symbol>;
  /** Peer id scopes invalidation only. It never authorizes an event. */
  activity?: Map<string, { peer: string; timer: ReturnType<typeof setTimeout> }>;
};

/**
 * Messenger real-time gateway (MA-DEC-022). Authenticated by a socket ticket; joins only the
 * server-chosen rooms `account:<id>` and `session:<id>` (clients cannot join rooms). Every
 * conversation-scoped event is authorized against membership and blocks on the server.
 */
@WebSocketGateway({ path: socketPath })
@MessengerRoute()
export class MessengerGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy,
    RealtimeSink,
    CallSink
{
  @WebSocketServer() server!: Server;
  private sweep: NodeJS.Timeout | undefined;
  private callSweep: NodeJS.Timeout | undefined;
  private orphanSweep: NodeJS.Timeout | undefined;
  /** A lost connection that comes back this soon never shows as going offline (MA-DEC-037). */
  static readonly offlineGraceMs = 5_000;
  private unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(SOCKET_TICKETS) private readonly tickets: SocketTickets,
    @Inject(PRESENCE) private readonly presence: Presence,
    @Inject(MESSENGER_ACCESS) private readonly access: IdentityAccess,
    @Inject(MESSENGER_SERVICE) private readonly messenger: MessengerService,
    @Optional() @Inject(CALLS) private readonly calls: CallService | null = null,
  ) {}

  afterInit(): void {
    // Sign-out ends this session's sockets at once, on every instance (Redis adapter).
    this.unsubscribe = this.access.onSessionEnded((sessionId) => this.endSession(sessionId));
    // A block on another instance: forget the typing lookups pending on this one too.
    this.server.on(forgetTypingEvent, (ids: unknown) => {
      if (Array.isArray(ids))
        void this.forgetTyping(ids.filter((id) => typeof id === 'string')).catch(() => {});
    });
    // Every 15 s: drop sockets whose session was revoked, expired or whose account is no longer
    // active (covers sign-out elsewhere, recovery, suspension); refresh presence.
    this.sweep = setInterval(() => void this.check().catch(() => {}), 15_000);
    this.sweep.unref();
    if (this.calls) {
      this.calls.attach(this);
      // Ringing, connecting and reconnect timeouts (MA-DEC-036).
      this.callSweep = setInterval(() => void this.calls?.sweep().catch(() => {}), 3_000);
      this.callSweep.unref();
      this.orphanSweep = setInterval(
        () => void this.calls?.sweepOrphans().catch(() => {}),
        5 * 60_000,
      );
      this.orphanSweep.unref();
    }
  }

  onModuleDestroy(): void {
    clearInterval(this.sweep);
    clearInterval(this.callSweep);
    clearInterval(this.orphanSweep);
    this.unsubscribe?.();
  }

  private endSession(sessionId: string): void {
    const room = `session:${sessionId}`;
    this.server.to(room).emit('session.ended', {});
    this.server.in(room).disconnectSockets(true);
  }

  private async check(): Promise<void> {
    const sockets = await this.server.local.fetchSockets();
    const data = sockets.map((socket) => ({ id: socket.id, ...(socket.data as SocketData) }));
    const valid = await this.access.validSessions([...new Set(data.map((d) => d.sessionId))]);
    for (const socket of sockets) {
      const sessionId = (socket.data as SocketData).sessionId;
      if (!valid.has(sessionId)) {
        socket.emit('session.ended', {});
        socket.disconnect(true);
      }
    }
    await this.presence.refresh(
      data
        // Call sockets never count as presence.
        .filter(
          (d) =>
            valid.has(d.sessionId) &&
            d.purpose === 'messages' &&
            this.server.sockets.sockets.has(d.id),
        )
        .map((d) => ({ accountId: d.accountId, socketId: d.id })),
    );
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const principal = await this.tickets.consume(socket.handshake.auth?.ticket);
      const valid = principal ? await this.access.validSessions([principal.sessionId]) : null;
      if (!principal || !valid?.has(principal.sessionId)) {
        socket.emit('session.ended', {});
        socket.disconnect(true);
        return;
      }
      const purpose = socket.handshake.auth?.purpose === 'calls' ? 'calls' : 'messages';
      if (purpose === 'calls' && !this.calls) {
        socket.disconnect(true);
        return;
      }
      socket.data = {
        accountId: principal.accountId,
        sessionId: principal.sessionId,
        purpose,
        signals: { windowStart: Date.now(), count: 0 },
        typing: { windowStart: Date.now(), count: 0 },
        targets: new Map(),
      } satisfies SocketData;
      if (purpose === 'calls') {
        await socket.join([`calls:${principal.accountId}`, `session:${principal.sessionId}`]);
        socket.emit('ready', { accountId: principal.accountId });
        await this.calls?.replayRinging(principal.accountId, socket.id);
        return;
      }
      await socket.join([`account:${principal.accountId}`, `session:${principal.sessionId}`]);
      socket.emit('ready', { accountId: principal.accountId });
      if (await this.presence.connect(principal.accountId, socket.id))
        await this.announce(principal.accountId, { online: true, lastSeenAt: null });
    } catch (error) {
      log.warn(`Socket connection refused (${error instanceof Error ? error.name : 'error'})`);
      socket.disconnect(true);
    }
  }

  async handleDisconnect(socket: Socket): Promise<void> {
    const data = socket.data as Partial<SocketData>;
    if (!data.accountId) return;
    if (data.purpose === 'calls') {
      await this.calls?.socketGone(data.accountId, socket.id).catch(() => {});
      return;
    }
    try {
      await this.stopActivity(socket, true);
      if (await this.presence.disconnect(data.accountId, socket.id)) {
        const accountId = data.accountId;
        const lastSeenAt = await this.messenger.recordLastSeen(accountId, new Date());
        // A reload or a short network drop is not "offline": look again after a moment.
        setTimeout(() => {
          void this.announce(accountId, { online: false, lastSeenAt }).catch(() => {});
        }, MessengerGateway.offlineGraceMs).unref();
      }
    } catch {
      // Presence is best effort; it expires by itself.
    }
  }

  /** Presence goes only to people who share a conversation and are not blocked either way. */
  private async announce(
    accountId: string,
    state?: { online: boolean; lastSeenAt: string | null },
  ): Promise<void> {
    // Recheck after the grace period and contact lookup. A reconnect or a privacy
    // change can invalidate the state captured at disconnect.
    const contacts = await this.messenger.contacts(accountId);
    const online = (await this.presence.online([accountId])).has(accountId);
    if (state && online !== state.online) return;
    const active = await this.access.activeAccounts([accountId, ...contacts]);
    if (!active.has(accountId)) return;
    await this.messenger.publishRealtime(
      accountId,
      contacts.filter((id) => active.has(id)),
      null,
      (contact, profile) => {
        if (state?.online && !profile.showOnline) return;
        const lastSeenAt =
          !online &&
          profile.showLastSeen &&
          state?.lastSeenAt &&
          profile.lastSeenAt?.getTime() === Date.parse(state.lastSeenAt)
            ? state.lastSeenAt
            : null;
        if (state && !profile.showOnline && !lastSeenAt) return;
        this.toAccount(contact, 'presence.changed', {
          accountId,
          online: online && profile.showOnline,
          lastSeenAt,
        });
      },
    );
  }

  toAccount(accountId: string, event: string, payload: unknown): void {
    this.server.to(`account:${accountId}`).emit(event, payload);
  }

  /** The Redis adapter's publishing connection; absent without the adapter. */
  private publisher(): Redis | undefined {
    return (this.server.sockets.adapter as unknown as { pubClient?: Redis }).pubClient;
  }

  /** Outbox events wait in PostgreSQL until they can be published to every instance. */
  ready(): boolean {
    if (!this.server) return false;
    const publisher = this.publisher();
    return !publisher || publisher.status === 'ready';
  }

  /**
   * A reply to PING proves Redis took everything published before it on the same connection.
   * It says nothing about another instance or a device receiving it.
   */
  async confirm(): Promise<void> {
    const publisher = this.publisher();
    if (!publisher) return;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        publisher.ping(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Publish not confirmed')), 3_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Cancel pending typing lookups on every instance. */
  async blockChanged(accountIds: readonly string[], blocked: boolean): Promise<void> {
    void this.forgetTyping(accountIds).catch(() => {});
    try {
      this.server.serverSideEmit(forgetTypingEvent, [...accountIds]);
    } catch {
      // A single instance without a cluster adapter has nobody else to tell.
    }
    void this.refreshPairPresence(accountIds, blocked).catch(() => {});
    // A block ends a call between the two people at once (MA-DEC-036). A failure reaches the
    // relay, which keeps the event and tries again.
    if (blocked) await this.calls?.endBetween(accountIds);
  }

  /**
   * After a block neither person keeps showing the other as online: each is told what an
   * offline contact would look like, so the event does not say who blocked. After an unblock
   * the real state is announced again.
   */
  private async refreshPairPresence(
    accountIds: readonly string[],
    blocked: boolean,
  ): Promise<void> {
    const [a, b] = accountIds;
    if (!a || !b) return;
    if (!blocked) {
      await Promise.all([this.announce(a), this.announce(b)]);
      return;
    }
    if (!(await this.messenger.sharesConversation(a, b))) return;
    const offline = { online: false, lastSeenAt: null };
    this.toAccount(a, 'presence.changed', { accountId: b, ...offline });
    this.toAccount(b, 'presence.changed', { accountId: a, ...offline });
  }

  /**
   * Who may see this person changed (MA-DEC-037): typing targets are looked up again, and
   * contacts get the online state they are now allowed to see.
   */
  privacyChanged(accountId: string): void {
    void this.forgetTyping([accountId]).catch(() => {});
    try {
      this.server.serverSideEmit(forgetTypingEvent, [accountId]);
    } catch {
      // A single instance without a cluster adapter has nobody else to tell.
    }
    void this.announce(accountId).catch(() => {});
  }

  private async forgetTyping(accountIds: readonly string[]): Promise<void> {
    if (!accountIds.length) return;
    const sockets = await this.server
      .in(accountIds.map((id) => `account:${id}`))
      .local.fetchSockets();
    await Promise.all(sockets.map((socket) => this.stopActivity(socket, false, accountIds)));
  }

  private async stopActivity(
    socket: Pick<Socket, 'id' | 'data'>,
    notify: boolean,
    affected: readonly string[] = [],
  ) {
    const data = socket.data as SocketData;
    data.targets?.clear();
    if (!data.activity?.size) return;
    const ids: string[] = [];
    for (const [id, lease] of data.activity) {
      if (affected.length > 1 && !affected.includes(lease.peer)) continue;
      clearTimeout(lease.timer);
      data.activity.delete(id);
      ids.push(id);
    }
    await Promise.all(
      ids.map(async (conversationId) => {
        try {
          await this.presence.coordinateTyping(
            data.accountId,
            conversationId,
            socket.id,
            async (change, current) => {
              // An invalidation can wait behind a fresh start on this socket.
              if (data.activity?.has(conversationId)) return;
              if ((await change(false)) || !notify || !current()) return;
              const target = await this.messenger.typingTarget(data.accountId, conversationId);
              if (!target || !current()) return;
              await this.messenger.publishRealtime(
                data.accountId,
                [target],
                conversationId,
                (recipient) => {
                  if (current())
                    this.toAccount(recipient, 'typing.changed', {
                      accountId: data.accountId,
                      conversationId,
                      typing: false,
                    });
                },
              );
            },
          );
        } catch {
          /* The Redis lease and recipient timer expire independently. */
        }
      }),
    );
  }

  @SubscribeMessage('typing.start')
  typingStart(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<void> {
    return this.typing(socket, body, true);
  }

  @SubscribeMessage('typing.stop')
  typingStop(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown): Promise<void> {
    return this.typing(socket, body, false);
  }

  private async typing(socket: Socket, body: unknown, typing: boolean): Promise<void> {
    const data = socket.data as SocketData;
    const parsed = schemas.typing.safeParse(body);
    if (!data?.accountId || data.purpose === 'calls' || !parsed.success) return;
    const now = Date.now();
    if (now - data.typing.windowStart > 10_000) data.typing = { windowStart: now, count: 0 };
    if (++data.typing.count > 20) return;
    const { conversationId } = parsed.data;
    const pending = Symbol();
    data.targets.set(conversationId, pending);
    const current = () =>
      data.targets.get(conversationId) === pending &&
      !socket.disconnected &&
      Date.now() - now < 4000;
    try {
      const target = await this.messenger.typingTarget(data.accountId, conversationId);
      if (!target || !current() || !data.sessionId) return;
      await this.presence.coordinateTyping(
        data.accountId,
        conversationId,
        socket.id,
        async (change, owned) => {
          if (!current()) return;
          const any = await change(typing);
          let accepted = false;
          try {
            if (!current() || !owned()) return;
            const active = await this.access.activeAccounts([target]);
            if (!active.has(target) || !current() || !owned()) return;
            const valid = await this.access.validSessions([data.sessionId]);
            if (!valid.has(data.sessionId) || !current() || !owned()) return;
            await this.messenger.publishRealtime(
              data.accountId,
              [target],
              conversationId,
              (recipient) => {
                if (!current() || !owned()) return;
                const activity = (data.activity ??= new Map());
                clearTimeout(activity.get(conversationId)?.timer);
                activity.delete(conversationId);
                if (typing) {
                  const timer = setTimeout(() => activity.delete(conversationId), 6000);
                  timer.unref();
                  activity.set(conversationId, { peer: recipient, timer });
                }
                if (any === typing)
                  this.toAccount(recipient, 'typing.changed', {
                    conversationId,
                    accountId: data.accountId,
                    typing,
                  });
                accepted = true;
              },
            );
          } finally {
            // A denied or superseded start must not mask a different tab's stop.
            if (typing && !accepted) await change(false);
          }
        },
      );
    } catch {
      // No local fallback can establish an account-wide aggregate.
    } finally {
      if (data.targets.get(conversationId) === pending) data.targets.delete(conversationId);
    }
  }

  // ─── voice calls (MA-DEC-036) ───────────────────────────────────────────────────────────

  toSocket(socketId: string, event: string, payload: unknown): void {
    this.server.to(socketId).emit(event, payload);
  }

  toCallSockets(accountId: string, event: string, payload: unknown): void {
    this.server.to(`calls:${accountId}`).emit(event, payload);
  }

  async hasCallSockets(accountId: string): Promise<boolean> {
    return (await this.server.in(`calls:${accountId}`).fetchSockets()).length > 0;
  }

  /**
   * Runs one call operation for an authenticated call socket and answers through the
   * acknowledgement: `{ok: true, ...}` or `{ok: false, code, reason?}`. Never throws.
   */
  private async callOp<T extends z.ZodType>(
    socket: Socket,
    schema: T,
    body: unknown,
    work: (principal: Principal, input: z.infer<T>) => Promise<object | void>,
  ): Promise<object> {
    const data = socket.data as Partial<SocketData>;
    if (!this.calls || data.purpose !== 'calls' || !data.accountId || !data.sessionId)
      return { ok: false, code: 'NOT_FOUND' };
    const parsed = schema.safeParse(body);
    if (!parsed.success) return { ok: false, code: 'VALIDATION_FAILED' };
    try {
      const result = await work(
        { accountId: data.accountId, sessionId: data.sessionId } as Principal,
        parsed.data,
      );
      return { ok: true, ...(result ?? {}) };
    } catch (error) {
      if (error instanceof MessengerError)
        return {
          ok: false,
          code: error.code,
          ...(error.reason ? { reason: error.reason } : {}),
          ...(error.retryAfter ? { retryAfter: error.retryAfter } : {}),
        };
      log.warn(`Call operation failed (${error instanceof Error ? error.name : 'error'})`);
      return { ok: false, code: 'DEPENDENCY_UNAVAILABLE' };
    }
  }

  @SubscribeMessage('call.invite')
  callInvite(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    return this.callOp(socket, schemas.callInvite, body, (principal, input) =>
      this.calls!.invite(principal, socket.id, input.conversationId),
    );
  }

  @SubscribeMessage('call.accept')
  callAccept(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    return this.callOp(socket, schemas.callId, body, (principal, input) =>
      this.calls!.accept(principal, socket.id, input.callId),
    );
  }

  /** Cancel (caller, ringing), decline (callee, ringing) or hang up (answered). */
  @SubscribeMessage('call.leave')
  callLeave(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    return this.callOp(socket, schemas.callId, body, (principal, input) =>
      this.calls!.leave(principal, socket.id, input.callId),
    );
  }

  @SubscribeMessage('call.media')
  callMedia(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    return this.callOp(socket, schemas.callMedia, body, (principal, input) =>
      this.calls!.media(principal, socket.id, input.callId, input.state),
    );
  }

  @SubscribeMessage('call.resume')
  callResume(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    return this.callOp(socket, schemas.callResume, body, (principal, input) =>
      this.calls!.resume(principal, socket.id, input.callId, input.token),
    );
  }

  @SubscribeMessage('call.signal')
  callSignal(@ConnectedSocket() socket: Socket, @MessageBody() body: unknown) {
    const data = socket.data as Partial<SocketData>;
    const now = Date.now();
    if (data.signals) {
      if (now - data.signals.windowStart > 60_000) data.signals = { windowStart: now, count: 0 };
      // ICE gathering sends a few dozen candidates; restarts a few more. Floods stop here.
      if (++data.signals.count > 300) return Promise.resolve({ ok: false, code: 'RATE_LIMITED' });
    }
    return this.callOp(socket, schemas.callSignal, body, (principal, input) =>
      this.calls!.signal(principal, socket.id, input.callId, input.signal),
    );
  }
}

/**
 * Socket.IO server options for Messenger: WebSocket transport only (no long-polling, so no
 * sticky sessions and no cookie use), exact-origin check before the handshake, small frames,
 * and the Redis adapter so rooms and broadcasts work across API instances.
 */
export class MessengerIoAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly config: MessengerConfig,
    private readonly clients: { pub: Redis; sub: Redis },
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const allowed = new Set(this.config.allowedOrigins);
    const server = super.createIOServer(port, {
      ...options,
      path: socketPath,
      transports: ['websocket'],
      serveClient: false,
      maxHttpBufferSize: 8 * 1024,
      pingInterval: 20_000,
      pingTimeout: 20_000,
      cors: { origin: [...allowed], credentials: false },
      allowRequest: (req, callback) => callback(null, allowed.has(req.headers.origin ?? '')),
    } as ServerOptions) as Server;
    server.adapter(createAdapter(this.clients.pub, this.clients.sub));
    return server;
  }
}
