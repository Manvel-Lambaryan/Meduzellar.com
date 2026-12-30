import { z } from 'zod';
import { resolveRequestActor } from './privacy.js';
import { read, write } from './operations.js';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import { FeedRoute } from '../security.js';
import { FeedService } from './service.js';
import {
  create,
  edit,
  visibilityChange,
  empty,
  page,
  id,
  precondition,
  type Change,
} from './contracts.js';

@Controller('network/feed/posts')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class FeedController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(FeedService) private readonly service: FeedService,
  ) {
    this.cookies = new CookieJar(config);
  }
  private actor(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    return resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
  }
  @Get()
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const actor = await this.actor(req, res);
    const { cursor, weak, stream, search } = parse(page, req.query);
    return this.service.read(actor, null, cursor, !!weak, { stream, search });
  }
  @Get(':id')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return (await this.service.read(await this.actor(req, res), parse(id, req.params.id))).items[0];
  }
  @Post()
  async publish(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.service.publish(await this.actor(req, res), parse(create, req.body));
  }
  private async mutate(req: Request, res: Response, action: Change['action']) {
    const actor = await this.actor(req, res);
    const version = precondition(req.headers['if-match']);
    const key = parse(id, req.params.id);
    const office = parse(z.strictObject({ office: id.optional() }), req.query).office;
    if (action === 'edit')
      return this.service.change(actor, key, version, { action, ...parse(edit, req.body) }, office);
    if (action === 'visibility')
      return this.service.change(
        actor,
        key,
        version,
        {
          action,
          ...parse(visibilityChange, req.body),
        },
        office,
      );
    parse(empty, req.body ?? {});
    return this.service.change(actor, key, version, { action }, office);
  }
  @Patch(':id')
  @HttpCode(200)
  edit(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.mutate(req, res, 'edit');
  }
  @Patch(':id/visibility')
  @HttpCode(200)
  visibility(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.mutate(req, res, 'visibility');
  }
  @Post(':id/archive')
  @HttpCode(200)
  archive(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.mutate(req, res, 'archive');
  }
  @Post(':id/restore')
  @HttpCode(200)
  restore(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.mutate(req, res, 'restore');
  }
  @Delete(':id')
  @HttpCode(200)
  delete(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.mutate(req, res, 'delete');
  }

  @Get(':id/engagement')
  async query(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.service.query(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(read, req.query),
    );
  }
  @Post(':id/engagement')
  @HttpCode(200)
  async execute(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.service.execute(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(write, req.body),
    );
  }
}
