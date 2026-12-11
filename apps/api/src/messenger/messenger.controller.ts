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
import { MessengerError, messengerMessages, messengerStatus } from './errors.js';
import type { MessengerLimits } from './limits.js';
import type { MessengerService } from './messenger.service.js';
import {
  MESSENGER_ACCESS,
  MESSENGER_SERVICE,
  SOCKET_TICKETS,
  socketPath,
  type SocketTickets,
} from './realtime.js';
import type { OutboxRelay } from './relay.js';
import { schemas } from './rules.js';

export const OUTBOX_RELAY = Symbol('OUTBOX_RELAY');
export const MESSENGER_LIMITS = Symbol('MESSENGER_LIMITS');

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
    await this.messenger.remove(principal, id(messageId), parse(schemas.deleteScope, query).scope);
    this.publish();
  }
}
