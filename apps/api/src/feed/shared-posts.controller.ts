import { Controller, Get, Inject, Req, Res, UseFilters } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import { FeedRoute } from '../security.js';
import { id } from './contracts.js';
import { resolveRequestActor } from './privacy.js';
import { FeedService } from './service.js';
import { sharedPostBatch } from './shared-posts.js';

const query = z.strictObject({
  ids: z
    .string()
    .transform((value) => [...new Set(value.split(','))])
    .pipe(z.array(id).min(1).max(sharedPostBatch)),
});

/** The previews of posts shared in messages, each resolved for the person asking. */
@Controller('network/feed/shared-posts')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class SharedPostController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(FeedService) private readonly service: FeedService,
  ) {
    this.cookies = new CookieJar(config);
  }

  @Get()
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
    return { items: await this.service.sharedPosts(actor, parse(query, req.query).ids) };
  }
}
