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
import { pipeline } from 'node:stream/promises';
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
import { id, precondition } from './contracts.js';
import { deny } from './operations.js';
import { FeedService } from './service.js';
import { startUpload, uploadAction } from './uploads.js';

@Controller('network/feed')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class FeedMediaController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(FeedService) private readonly feed: FeedService,
  ) {
    this.cookies = new CookieJar(config);
  }
  private actor(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    return resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
  }
  @Post('uploads')
  async start(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.feed.initiate(await this.actor(req, res), parse(startUpload, req.body));
  }
  @Get('uploads/:id')
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.feed.upload(await this.actor(req, res), parse(id, req.params.id));
  }
  @Post('uploads/:id')
  @HttpCode(200)
  async update(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.feed.upload(
      await this.actor(req, res),
      parse(id, req.params.id),
      parse(uploadAction, req.body),
    );
  }
  @Get('posts/:post/media')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.feed.mediaList(await this.actor(req, res), parse(id, req.params.post));
  }
  @Patch('posts/:post/media')
  async downloads(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.feed.downloads(
      await this.actor(req, res),
      parse(id, req.params.post),
      precondition(req.headers['if-match']),
      parse(z.strictObject({ downloads: z.boolean() }), req.body).downloads,
    );
  }
  @Get('posts/:post/media/:id/:variant')
  async stream(@Req() req: Request, @Res() res: Response) {
    const actor = await this.actor(req, res);
    const query = parse(
      z.strictObject({ comment: id.optional(), download: z.literal('1').optional() }),
      req.query,
    );
    const variant = parse(
      z.string().regex(/^(master|thumbnail|poster|cover|[0-9]{3,4}p?)$/),
      req.params.variant,
    );
    const { store, output } = await this.feed.delivery(
      actor,
      parse(id, req.params.post),
      parse(id, req.params.id),
      variant,
      query.comment,
      !!query.download,
    );
    let start = 0,
      end = output.bytes - 1;
    const header = req.headers.range;
    if (header) {
      const match = /^bytes=(\d{1,10})?-(\d{1,10})?$/.exec(header);
      if (!match || (!match[1] && !match[2])) deny('VALIDATION_FAILED');
      if (match[1]) {
        start = Number(match[1]);
        if (match[2]) end = Math.min(end, Number(match[2]));
      } else start = Math.max(0, output.bytes - Number(match[2]));
      if (start > end) {
        res.status(416).setHeader('Content-Range', 'bytes */' + output.bytes);
        res.end();
        return;
      }
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${output.bytes}`);
    }
    const size = end - start + 1;
    res.setHeader('Content-Type', output.mime);
    res.setHeader('Content-Length', size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', query.download ? 'attachment' : 'inline');
    await pipeline(store.read(output.key, start, size), res);
  }
}
