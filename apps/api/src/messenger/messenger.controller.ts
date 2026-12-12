import {
  type ArgumentsHost,
  Body,
  Catch,
  Controller,
  Delete,
  type ExceptionFilter,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { IdentityAccess, Principal } from '../identity/access.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { errorBody } from '../safe-exception.filter.js';
import { MessengerRoute } from '../security.js';
import { callTimeouts, iceServersFor, type CallService } from './calls.js';
import { MessengerError, messengerMessages, messengerStatus } from './errors.js';
import type { MessengerLimits } from './limits.js';
import type { MessageInteractions } from './interactions.js';
import type { MessengerService } from './messenger.service.js';
import {
  CALLS,
  MESSENGER_ACCESS,
  MESSENGER_SERVICE,
  SOCKET_TICKETS,
  socketPath,
  type SocketTickets,
} from './realtime.js';
import type { OutboxRelay } from './relay.js';
import { schemas } from './rules.js';
import { voiceMimeTypes } from './voice.js';

export const OUTBOX_RELAY = Symbol('OUTBOX_RELAY');
export const MESSENGER_LIMITS = Symbol('MESSENGER_LIMITS');
export const MESSENGER_INTERACTIONS = Symbol('MESSENGER_INTERACTIONS');

/** Contract envelope; `reason` is a stable refinement with no personal data. */
@Catch()
export class MessengerExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const correlationId = response.getHeader('X-Request-Id');
    response.setHeader('Cache-Control', 'no-store');
    if (exception instanceof MessengerError) {
      if (exception.retryAfter) response.setHeader('Retry-After', String(exception.retryAfter));
      response.status(messengerStatus[exception.code]).json({
        error: {
          code: exception.code,
          message: messengerMessages[exception.code],
          correlationId: typeof correlationId === 'string' ? correlationId : null,
          ...(exception.reason ? { reason: exception.reason } : {}),
          ...(exception.retryAfter ? { retryAfter: exception.retryAfter } : {}),
        },
      });
      return;
    }
    if (exception instanceof OwnerDatabaseError) {
      const status = exception.kind === 'CONFLICT' ? 409 : exception.kind === 'FAILED' ? 500 : 503;
      response.status(status).json(errorBody(status, correlationId));
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    response.status(status).json(errorBody(status, correlationId));
  }
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) throw new MessengerError('VALIDATION_FAILED');
  return result.data;
}

function id(value: string): string {
  return parse(schemas.uuid, value);
}

/** Path of the voice upload route, for the raw body parser and the CSRF guard (server.ts). */
export const voiceUploadPath = /^\/api\/v1\/conversations\/[0-9a-f-]{36}\/voice-messages\/?$/i;
export { voiceMimeTypes };

/** One `bytes=start-end` range of a body `size` long, or null when there is none to honor. */
export function byteRange(
  header: string | undefined,
  size: number,
): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return 'invalid';
  let start: number;
  let end: number;
  if (!match[1]) {
    // Suffix range: the last N bytes.
    const length = Number(match[2]);
    if (length === 0) return 'invalid';
    start = Math.max(0, size - length);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}

/**
 * Messenger HTTP API (MA-DEC-022). Every handler resolves the caller from the Identity session
 * cookie (FULL session, ACTIVE account) and the service authorizes the rest. Unsafe methods
 * already passed the CSRF guard (exact Origin, JSON). Every response is `no-store`.
 */
@Controller()
@MessengerRoute()
@UseFilters(MessengerExceptionFilter)
export class MessengerController {
  constructor(
    @Inject(MESSENGER_ACCESS) private readonly access: IdentityAccess,
    @Inject(MESSENGER_SERVICE) private readonly messenger: MessengerService,
    @Inject(SOCKET_TICKETS) private readonly tickets: SocketTickets,
    @Inject(OUTBOX_RELAY) private readonly relay: OutboxRelay,
    @Inject(MESSENGER_LIMITS) private readonly limits: MessengerLimits,
    @Inject(MESSENGER_INTERACTIONS) private readonly interactions: MessageInteractions,
    @Optional() @Inject(CALLS) private readonly calls: CallService | null = null,
  ) {}

  private async principal(req: Request, res: Response): Promise<Principal> {
    res.setHeader('Cache-Control', 'no-store');
    const principal = await this.access.fromRequest(req);
    if (!principal) throw new MessengerError('UNAUTHENTICATED');
    return principal;
  }

  /** After a write: publish its outbox event now instead of waiting for the poll. */
  private publish(): void {
    void this.relay.kick();
  }

  @Get('messenger/profile')
  async profile(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const principal = await this.principal(req, res);
    return { profile: await this.messenger.getProfile(principal) };
  }

  @Put('messenger/profile')
  async saveProfile(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    return { profile: await this.messenger.saveProfile(principal, parse(schemas.profile, body)) };
  }

  @Get('messenger/people')
  async people(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.messenger.searchPeople(principal, parse(schemas.search, query));
  }

  /** Another person's profile card (MA-DEC-034); 404 for anyone the caller may not see. */
  @Get('messenger/people/:accountId')
  async person(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    const principal = await this.principal(req, res);
    return { person: await this.messenger.person(principal, id(accountId)) };
  }

  /**
   * Voice call settings for this person (MA-DEC-036): ICE servers (TURN credentials expire
   * within an hour and name the account) and the ringing time. 503 where calls are off.
   */
  @Get('messenger/calls/config')
  async callsConfig(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const principal = await this.principal(req, res);
    if (!this.calls) throw new MessengerError('DEPENDENCY_UNAVAILABLE', 'CALLS_UNAVAILABLE');
    return {
      iceServers: iceServersFor(this.calls.config, principal.accountId),
      ringSeconds: callTimeouts.ringingMs / 1000,
    };
  }

  @Post('messenger/socket-tickets')
  @HttpCode(201)
  async socketTicket(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    const principal = await this.principal(req, res);
    await this.limits.consume('ticket', principal.accountId);
    return { ...(await this.tickets.issue(principal)), path: socketPath };
  }

  @Post('messenger/blocks')
  @HttpCode(204)
  async block(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    await this.messenger.setBlock(principal, parse(schemas.block, body).accountId, true);
    this.publish();
  }

  @Delete('messenger/blocks/:accountId')
  @HttpCode(204)
  async unblock(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    const principal = await this.principal(req, res);
    await this.messenger.setBlock(principal, id(accountId), false);
    this.publish();
  }

  @Post('messenger/reports')
  @HttpCode(201)
  async report(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.messenger.report(principal, parse(schemas.report, body));
  }

  @Get('conversations')
  async list(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.messenger.listConversations(principal, parse(schemas.list, query).cursor);
  }

  /** Opens (or creates once) the private conversation with a person. */
  @Post('conversations')
  async open(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const { peerAccountId } = parse(schemas.createConversation, body);
    const conversation = await this.messenger.openPrivate(principal, peerAccountId);
    this.publish();
    return { conversation };
  }

  @Get('conversations/:id')
  async conversation(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
  ) {
    const principal = await this.principal(req, res);
    return { conversation: await this.messenger.conversationFor(principal, id(conversationId)) };
  }

  @Get('conversations/:id/messages')
  async history(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.messenger.history(principal, id(conversationId), parse(schemas.history, query));
  }

  /** Durable send: 201 when stored now, 200 when this clientMessageId was already stored. */
  @Post('conversations/:id/messages')
  async send(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.messenger.send(
      principal,
      id(conversationId),
      parse(schemas.send, body),
    );
    res.status(result.created ? 201 : 200);
    this.publish();
    return { message: result.message };
  }

  /**
   * Voice message upload (MA-DEC-035): the raw audio is the body (server.ts parses it only on
   * this route, ≤ 4 MB); metadata is in the query. Same answers as a text send.
   */
  @Post('conversations/:id/voice-messages')
  async sendVoice(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    const meta = parse(schemas.voice, query);
    const audio: unknown = req.body;
    if (!Buffer.isBuffer(audio)) throw new MessengerError('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO');
    const result = await this.messenger.sendVoice(principal, id(conversationId), {
      ...meta,
      contentType: String(req.headers['content-type'] ?? ''),
      audio,
    });
    res.status(result.created ? 201 : 200);
    this.publish();
    return { message: result.message };
  }

  /**
   * A voice message's audio, decrypted for a member of its conversation. Supports a single
   * byte range so the player can seek. Never cached by the browser or anything in between.
   */
  @Get('messages/:id/voice')
  async voice(
    @Req() req: Request,
    @Res() res: Response,
    @Param('id') messageId: string,
  ): Promise<void> {
    const principal = await this.principal(req, res);
    const { mimeType, data } = await this.messenger.voiceAudio(principal, id(messageId));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const range = byteRange(req.headers.range, data.length);
    if (range === 'invalid') {
      res.status(416).setHeader('Content-Range', `bytes */${data.length}`).end();
      return;
    }
    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${data.length}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      res.end(req.method === 'HEAD' ? undefined : data.subarray(range.start, range.end + 1));
      return;
    }
    res.status(200).setHeader('Content-Length', String(data.length));
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  @Post('conversations/:id/receipts')
  async receipts(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.messenger.receipts(
      principal,
      id(conversationId),
      parse(schemas.receipts, body),
    );
    this.publish();
    return result;
  }

  @Patch('messages/:id')
  async edit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const message = await this.messenger.edit(principal, id(messageId), parse(schemas.edit, body));
    this.publish();
    return { message };
  }

  @Delete('messages/:id')
  @HttpCode(204)
  async remove(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    await this.messenger.remove(
      principal,
      [id(messageId)],
      parse(schemas.deleteScope, query).scope,
    );
    this.publish();
  }

  // ─── private messaging completion (MA-DEC-037) ─────────────────────────────

  /** What other people can find and see about the caller: only the fields sent change. */
  @Patch('messenger/settings')
  async settings(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const profile = await this.messenger.saveSettings(principal, parse(schemas.settings, body));
    this.publish();
    return { profile };
  }

  /** Message search. A POST, so the words never appear in a URL or an access log. */
  @Post('messenger/search')
  @HttpCode(200)
  async searchMessages(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.interactions.search(principal, parse(schemas.messageSearch, body));
  }

  /** Edits, deletions and reactions missed since a cursor. */
  @Get('conversations/:id/changes')
  async changes(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Query() query: unknown,
  ) {
    const principal = await this.principal(req, res);
    return this.interactions.changes(
      principal,
      id(conversationId),
      parse(schemas.changes, query).cursor,
    );
  }

  @Get('conversations/:id/pins')
  async pins(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
  ) {
    const principal = await this.principal(req, res);
    return this.interactions.pins(principal, id(conversationId));
  }

  @Patch('conversations/:id/preferences')
  async preferences(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const conversation = await this.interactions.setPreferences(
      principal,
      id(conversationId),
      parse(schemas.conversationPreferences, body),
    );
    this.publish();
    return { conversation };
  }

  @Put('conversations/:id/draft')
  async draft(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.interactions.saveDraft(
      principal,
      id(conversationId),
      parse(schemas.draft, body),
    );
    this.publish();
    return result;
  }

  /** Clears the caller's own copy of the history; the other member keeps theirs. */
  @Post('conversations/:id/clear')
  @HttpCode(200)
  async clear(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') conversationId: string,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    const principal = await this.principal(req, res);
    const conversation = await this.interactions.clear(principal, id(conversationId));
    this.publish();
    return { conversation };
  }

  @Post('messages/forward')
  @HttpCode(200)
  async forward(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.interactions.forward(principal, parse(schemas.forward, body));
    this.publish();
    return result;
  }

  @Post('messages/delete')
  @HttpCode(204)
  async removeMany(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const { messageIds, scope } = parse(schemas.bulkDelete, body);
    await this.messenger.remove(principal, messageIds, scope);
    this.publish();
  }

  @Put('messages/:id/reaction')
  async react(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
    @Body() body: unknown,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.interactions.react(
      principal,
      id(messageId),
      parse(schemas.reaction, body).emoji,
    );
    this.publish();
    return result;
  }

  @Delete('messages/:id/reaction')
  @HttpCode(200)
  async unreact(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
  ) {
    const principal = await this.principal(req, res);
    const result = await this.interactions.react(principal, id(messageId), null);
    this.publish();
    return result;
  }

  @Put('messages/:id/pin')
  @HttpCode(204)
  async pin(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
    @Body() body: unknown,
  ) {
    parse(schemas.empty, body);
    const principal = await this.principal(req, res);
    await this.interactions.pin(principal, id(messageId), true);
    this.publish();
  }

  @Delete('messages/:id/pin')
  @HttpCode(204)
  async unpin(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') messageId: string,
  ) {
    const principal = await this.principal(req, res);
    await this.interactions.pin(principal, id(messageId), false);
    this.publish();
  }
}
