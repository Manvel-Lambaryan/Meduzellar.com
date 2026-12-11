import type { INestApplicationContext } from '@nestjs/common';
import { Inject, Logger, type OnModuleDestroy } from '@nestjs/common';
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
import type { MessengerConfig } from './messenger.config.js';
import type { MessengerService, PresenceReader } from './messenger.service.js';
import type { RealtimeSink } from './relay.js';
import { schemas } from './rules.js';

export const MESSENGER_REDIS = Symbol('MESSENGER_REDIS');
export const MESSENGER_SERVICE = Symbol('MESSENGER_SERVICE');
export const MESSENGER_ACCESS = Symbol('MESSENGER_ACCESS');
export const SOCKET_TICKETS = Symbol('SOCKET_TICKETS');
export const PRESENCE = Symbol('PRESENCE');

/** Socket.IO endpoint path on the API's own HTTP server. */
export const socketPath = '/api/v1/messenger/socket';

/** Server-to-server event (Redis adapter) that drops cached typing targets after a block. */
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
 * expire by themselves (60 s). Never stored in PostgreSQL; typing is never stored at all.
 */
export class Presence implements PresenceReader {
  static readonly ttlMs = 60_000;

  constructor(private readonly redis: Redis) {}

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
  /** Typing events in the current window (simple per-socket flood control). */
  typing: { windowStart: number; count: number };
  /** conversationId → typing target, cached for 30 s to keep typing off the database. */
  targets: Map<string, { target: string | null; until: number }>;
};

/**
 * Messenger real-time gateway (MA-DEC-022). Authenticated by a socket ticket; joins only the
 * server-chosen rooms `account:<id>` and `session:<id>` (clients cannot join rooms). Every
 * conversation-scoped event is authorized against membership and blocks on the server.
 */
@WebSocketGateway({ path: socketPath })
@MessengerRoute()
export class MessengerGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy, RealtimeSink
{
  @WebSocketServer() server!: Server;
  private sweep: NodeJS.Timeout | undefined;
  private unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(SOCKET_TICKETS) private readonly tickets: SocketTickets,
    @Inject(PRESENCE) private readonly presence: Presence,
    @Inject(MESSENGER_ACCESS) private readonly access: IdentityAccess,
    @Inject(MESSENGER_SERVICE) private readonly messenger: MessengerService,
  ) {}

  afterInit(): void {
    // Sign-out ends this session's sockets at once, on every instance (Redis adapter).
    this.unsubscribe = this.access.onSessionEnded((sessionId) => this.endSession(sessionId));
    // A block on another instance: forget the typing targets cached on this one too.
    this.server.on(forgetTypingEvent, (ids: unknown) => {
      if (Array.isArray(ids)) void this.forgetTyping(ids.filter((id) => typeof id === 'string'));
    });
    // Every 15 s: drop sockets whose session was revoked, expired or whose account is no longer
    // active (covers sign-out elsewhere, recovery, suspension); refresh presence.
    this.sweep = setInterval(() => void this.check().catch(() => {}), 15_000);
    this.sweep.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.sweep);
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
        .filter((d) => valid.has(d.sessionId))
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
      socket.data = {
        accountId: principal.accountId,
        sessionId: principal.sessionId,
        typing: { windowStart: Date.now(), count: 0 },
        targets: new Map(),
      } satisfies SocketData;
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
    try {
      if (await this.presence.disconnect(data.accountId, socket.id)) {
        const lastSeenAt = await this.messenger.recordLastSeen(data.accountId, new Date());
        await this.announce(data.accountId, { online: false, lastSeenAt });
      }
    } catch {
      // Presence is best effort; it expires by itself.
    }
  }

  /** Presence goes only to people who share a conversation and are not blocked either way. */
  private async announce(
    accountId: string,
    state: { online: boolean; lastSeenAt: string | null },
  ): Promise<void> {
    for (const contact of await this.messenger.contacts(accountId))
      this.toAccount(contact, 'presence.changed', { accountId, ...state });
  }

  toAccount(accountId: string, event: string, payload: unknown): void {
    this.server.to(`account:${accountId}`).emit(event, payload);
  }

  /**
   * A block was added or removed (from the outbox relay): typing targets are cached per socket
   * for 30 s, so drop them for both people, here and on every other instance, and the next
   * typing event checks membership and blocks again.
   */
  blockChanged(accountIds: readonly string[]): void {
    void this.forgetTyping(accountIds);
    try {
      this.server.serverSideEmit(forgetTypingEvent, [...accountIds]);
    } catch {
      // A single instance without a cluster adapter has nobody else to tell.
    }
  }

  private async forgetTyping(accountIds: readonly string[]): Promise<void> {
    if (!accountIds.length) return;
    const sockets = await this.server
      .in(accountIds.map((id) => `account:${id}`))
      .local.fetchSockets();
    for (const socket of sockets) (socket.data as Partial<SocketData>).targets?.clear();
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
    if (!data?.accountId || !parsed.success) return;
    const now = Date.now();
    if (now - data.typing.windowStart > 10_000) data.typing = { windowStart: now, count: 0 };
    if (++data.typing.count > 20) return;
    const { conversationId } = parsed.data;
    let cached = data.targets.get(conversationId);
    if (!cached || cached.until < now) {
      cached = {
        target: await this.messenger.typingTarget(data.accountId, conversationId),
        until: now + 30_000,
      };
      data.targets.set(conversationId, cached);
    }
    if (!cached.target) return;
    this.toAccount(cached.target, 'typing.changed', {
      conversationId,
      accountId: data.accountId,
      typing,
    });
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
