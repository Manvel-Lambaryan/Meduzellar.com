import { resolveRequestActor } from './privacy.js';
import {
  Controller,
  Get,
  Post,
  Patch,
  Req,
  Res,
  Inject,
  UseFilters,
  HttpCode,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { FeedRoute } from '../security.js';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { id } from './contracts.js';
import { DraftService } from './draft-service.js';
import { chunkInput, draftAction, draftQuery, draftSave } from './draft-contract.js';
@Controller('network/feed/drafts')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class FeedDraftController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(DraftService) private readonly drafts: DraftService,
  ) {
    this.cookies = new CookieJar(config);
  }
  private actor(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    return resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
  }
  @Get()
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.drafts.list(await this.actor(req, res), parse(draftQuery, req.query));
  }
  @Get(':id')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.drafts.get(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(z.strictObject({ office: id.optional() }), req.query).office,
    );
  }
  @Post('chunks')
  @HttpCode(200)
  async chunk(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.drafts.chunk(await this.actor(req, res), parse(chunkInput, req.body));
  }
  @Patch(':id')
  async save(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.drafts.save(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(draftSave, req.body),
    );
  }
  @Post(':id/actions')
  @HttpCode(200)
  async action(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.drafts.act(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(draftAction, req.body),
    );
  }
}
