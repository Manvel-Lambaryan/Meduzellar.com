import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import { IdentityError } from '../identity/errors.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { ProfileRoute } from '../security.js';
import { maxRelationshipBatch, type RelationshipService } from './relationships.service.js';

export const RELATIONSHIP_SERVICE = Symbol('RELATIONSHIP_SERVICE');

const uuid = z.uuid();
const statusQuery = z.strictObject({
  ids: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(uuid).min(1).max(maxRelationshipBatch)),
});
const listQuery = z.strictObject({ cursor: uuid.optional() });
const requestQuery = z.strictObject({
  direction: z.enum(['incoming', 'outgoing']),
  cursor: uuid.optional(),
});
const empty = z.strictObject({});

/** Network relationships (`/api/v1/network`). The actor is always the signed-in account. */
@Controller('network')
@ProfileRoute()
@UseFilters(IdentityExceptionFilter)
export class RelationshipController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(RELATIONSHIP_SERVICE) private readonly relationships: RelationshipService,
  ) {
    this.cookies = new CookieJar(config);
  }

  private async actor(req: Request, res: Response): Promise<string> {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return actor.accountId;
  }

  @Get('relationships')
  async statuses(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const actor = await this.actor(req, res);
    return { items: await this.relationships.statuses(actor, parse(statusQuery, query).ids) };
  }

  @Get('connections')
  async connections(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const actor = await this.actor(req, res);
    return this.relationships.connections(actor, parse(listQuery, query).cursor ?? null);
  }

  @Get('connection-requests')
  async requests(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const actor = await this.actor(req, res);
    const { direction, cursor } = parse(requestQuery, query);
    return this.relationships.requests(actor, direction, cursor ?? null);
  }

  @Post('relationships/:accountId/follow')
  @HttpCode(200)
  async follow(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    parse(empty, body ?? {});
    return this.relationships.follow(await this.actor(req, res), parse(uuid, accountId));
  }

  @Delete('relationships/:accountId/follow')
  async unfollow(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    return this.relationships.unfollow(await this.actor(req, res), parse(uuid, accountId));
  }

  @Post('relationships/:accountId/connection-request')
  @HttpCode(200)
  async request(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    parse(empty, body ?? {});
    return this.relationships.requestConnection(await this.actor(req, res), parse(uuid, accountId));
  }

  @Delete('relationships/:accountId/connection-request')
  async cancel(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    return this.relationships.cancelRequest(await this.actor(req, res), parse(uuid, accountId));
  }

  @Post('relationships/:accountId/connection-request/accept')
  @HttpCode(200)
  async accept(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    parse(empty, body ?? {});
    return this.relationships.acceptRequest(await this.actor(req, res), parse(uuid, accountId));
  }

  @Post('relationships/:accountId/connection-request/decline')
  @HttpCode(200)
  async decline(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    parse(empty, body ?? {});
    return this.relationships.declineRequest(await this.actor(req, res), parse(uuid, accountId));
  }

  @Delete('relationships/:accountId/connection')
  async remove(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    return this.relationships.removeConnection(await this.actor(req, res), parse(uuid, accountId));
  }
}
