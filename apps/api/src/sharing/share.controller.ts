import { Body, Controller, HttpCode, Inject, Post, Req, Res, UseFilters } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import { IdentityError } from '../identity/errors.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { CookieJar, IDENTITY_ACCESS, IDENTITY_CONFIG } from '../identity/identity.controller.js';
import { resolveRequestActor } from '../feed/public.js';
import {
  MessengerError,
  MessengerExceptionFilter,
  messageText,
  OUTBOX_RELAY,
} from '../messenger/public.js';
import { MessengerRoute } from '../security.js';
import { maxShareRecipients, ShareService } from './share.service.js';

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const body = z.strictObject({
  /** Made by the client once per share; a retry sends the same one with the same content. */
  shareId: uuid,
  postId: uuid,
  recipients: z.array(uuid).min(1).max(maxShareRecipients),
  text: z.union([z.literal(''), messageText]).default(''),
});

@Controller('network/shares')
@MessengerRoute()
@UseFilters(MessengerExceptionFilter)
export class ShareController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACCESS) private readonly access: IdentityAccess,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(ShareService) private readonly shares: ShareService,
    @Inject(OUTBOX_RELAY) private readonly relay: { kick(): void },
  ) {
    this.cookies = new CookieJar(config);
  }

  @Post()
  @HttpCode(200)
  async share(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() input: unknown,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const principal = await this.access.fromRequest(req);
    if (!principal) throw new MessengerError('UNAUTHENTICATED');
    const parsed = body.safeParse(input);
    if (!parsed.success) throw new MessengerError('VALIDATION_FAILED');
    try {
      const actor = await resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
      return await this.shares.share(principal, actor, parsed.data);
    } catch (error) {
      throw asMessengerError(error);
    } finally {
      this.relay.kick();
    }
  }
}

/**
 * The session and the request limit report in Identity's terms; this route answers in
 * Messenger's, whose filter would otherwise turn them into a 500.
 */
function asMessengerError(error: unknown): unknown {
  if (!(error instanceof IdentityError)) return error;
  const code =
    error.code === 'RATE_LIMITED' || error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN'
      ? error.code
      : 'DEPENDENCY_UNAVAILABLE';
  return new MessengerError(code, undefined, error.detail.retryAfter);
}
