import { Controller, Get, Post, Req, Res, Inject, UseFilters, HttpCode } from '@nestjs/common';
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
import { resolveRequestActor } from './privacy.js';
import { DiscoveryService } from './discovery.js';
import { control, filters, pageRequest, refreshRequest } from './discovery-contract.js';

@Controller('network/feed/discovery')
@FeedRoute()
@UseFilters(IdentityExceptionFilter)
export class DiscoveryController {
  private readonly cookies: CookieJar;
  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(DiscoveryService) private readonly discovery: DiscoveryService,
  ) {
    this.cookies = new CookieJar(config);
  }
  private async actor(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    return resolveRequestActor(this.actors, this.cookies.read(req, 'session'));
  }
  @Post('page')
  @HttpCode(200)
  async page(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.discovery.page(await this.actor(req, res), parse(pageRequest, req.body));
  }
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.discovery.refresh(await this.actor(req, res), parse(refreshRequest, req.body));
  }
  @Post('suggestions')
  @HttpCode(200)
  async suggestions(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.discovery.suggestions(await this.actor(req, res), parse(filters, req.body));
  }
  @Get('settings')
  async settings(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.discovery.settings(await this.actor(req, res));
  }
  @Post('settings')
  @HttpCode(200)
  async controls(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.discovery.control(await this.actor(req, res), parse(control, req.body));
  }
}
