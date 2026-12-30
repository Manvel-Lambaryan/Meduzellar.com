import { Controller, Post, Req, Res, Inject, UseFilters, HttpCode } from '@nestjs/common';
import type { Request, Response } from 'express';
import { FeedRoute } from '../security.js';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { PostTransfer, transferInput } from './post-transfer.js';
import { resolveRequestActor } from './privacy.js';

@Controller('network/feed/post-payloads')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class PostTransferController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(PostTransfer) private readonly transfers: PostTransfer,
  ) {
    this.cookies = new CookieJar(config);
  }
  @Post()
  @HttpCode(200)
  async commit(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    return this.transfers.commit(
      await resolveRequestActor(this.actors, this.cookies.read(req, 'session')),
      parse(transferInput, req.body),
    );
  }
}
