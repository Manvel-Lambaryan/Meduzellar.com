/**
 * The assistant's API (`/api/v1/ai`, MA-DEC-043/044). Only an ACTIVE account with a full
 * session; unsafe requests pass the same origin and JSON guard as every other route. An answer
 * is streamed as server-sent events: `delta`, `sources`, `action`, then `done` or `error`.
 * With the studio on, this also records actions' outcomes and feedback.
 */
import {
  Body,
  Controller,
  Get,
  Inject,
  Optional,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import { IdentityError } from '../identity/errors.js';
import { CookieJar, IDENTITY_CONFIG, parse } from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import type { RateLimits } from '../identity/protection.js';
import { AiRoute } from '../security.js';
import { AiExceptionFilter } from './ai.errors.filter.js';
import type { AiService } from './ai.service.js';
import { AI_LIMITS, AI_SERVICE } from './ai.tokens.js';
import { chatRequest } from './rules.js';
import type { Studio } from './studio/container.js';
import { StudioError } from './studio/errors.js';
import { feedbackInput } from './studio/feedback.js';
import { STUDIO } from './studio/studio.base.js';

const heartbeatMs = 10_000;

const actionOutcome = z.strictObject({
  outcome: z.enum(['succeeded', 'failed', 'cancelled']),
  errorCode: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{1,47}$/)
    .optional(),
});

@Controller('ai')
@AiRoute()
@UseFilters(AiExceptionFilter)
export class AiController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(AI_SERVICE) private readonly assistant: AiService,
    @Inject(AI_LIMITS) private readonly limits: RateLimits,
    @Optional() @Inject(STUDIO) private readonly studio?: Studio,
  ) {
    this.cookies = new CookieJar(config);
  }

  private async account(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return actor;
  }

  private withStudio(): Studio {
    if (!this.studio) throw new StudioError('STUDIO_UNAVAILABLE');
    return this.studio;
  }

  @Get('status')
  async status(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { accountId } = await this.account(req, res);
    return this.assistant.status(accountId);
  }

  @Post('chat')
  async chat(@Req() req: Request, @Res() res: Response, @Body() body: unknown) {
    const gone = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) gone.abort();
    });
    const { accountId, intent } = await this.account(req, res);
    const { messages } = parse(chatRequest, body);
    const events = await this.assistant.answer(accountId, messages, gone.signal, { intent });

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    // `no-transform` keeps proxies from compressing, and so holding back, the parts.
    res.setHeader('Cache-Control', 'no-store, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), heartbeatMs);
    try {
      for await (const { type, ...data } of events) {
        if (res.destroyed) break;
        res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  }

  /** The person confirmed a consequential action; only then may its result be reported. */
  @Post('actions/:id/confirm')
  async confirm(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const { accountId, intent } = await this.account(req, res);
    const studio = this.withStudio();
    await studio.tools.confirm(
      { accountId, intent, role: await studio.access.role(accountId) },
      parse(z.uuid(), id),
    );
    return { confirmed: true };
  }

  @Post('actions/:id/result')
  async result(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const { accountId } = await this.account(req, res);
    const studio = this.withStudio();
    const { outcome, errorCode } = parse(actionOutcome, body);
    await studio.tools.finish(accountId, parse(z.uuid(), id), outcome, errorCode);
    return { recorded: true };
  }

  @Post('feedback')
  async feedback(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const { accountId } = await this.account(req, res);
    const studio = this.withStudio();
    const input = parse(feedbackInput, body);
    await this.limits.consume('aiFeedback', accountId);
    const live = await studio.configuration.live();
    return studio.feedback.submit(accountId, input, live.release);
  }
}
