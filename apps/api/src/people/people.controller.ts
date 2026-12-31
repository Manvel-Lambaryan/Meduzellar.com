import {
  Body,
  Controller,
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
import { PeopleService } from './people.service.js';

const uuid = z.uuid();
const cardsQuery = z.strictObject({
  ids: z
    .string()
    .transform((value) => value.split(','))
    .pipe(z.array(uuid).min(1).max(100)),
});

// Text people type when looking for someone: one spelling per name, one space between words.
const searchQuery = z.strictObject({
  q: z
    .string()
    .transform((value) =>
      value.normalize('NFC').trim().replace(/^@/, '').replace(/\s+/g, ' ').toLowerCase(),
    )
    .pipe(
      z
        .string()
        .min(1)
        .max(64)
        // eslint-disable-next-line no-control-regex
        .regex(/^[^\u0000-\u001F\u007F]+$/),
    ),
  cursor: z
    .string()
    .regex(/^[0-4]:[a-z][a-z0-9_]{2,31}$/)
    .optional(),
});
const readBody = z.strictObject({ through: z.iso.datetime() });

/** People as Network shows them (`/api/v1/network/people`). Signed-in accounts only. */
@Controller('network/people')
@ProfileRoute()
@UseFilters(IdentityExceptionFilter)
export class PeopleController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(PeopleService) private readonly people: PeopleService,
  ) {
    this.cookies = new CookieJar(config);
  }

  private async actor(req: Request, res: Response): Promise<string> {
    res.setHeader('Cache-Control', 'private, no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return actor.accountId;
  }

  @Get()
  async cards(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const actor = await this.actor(req, res);
    return { items: await this.people.cards(actor, parse(cardsQuery, query).ids) };
  }

  @Get('search')
  async search(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    const actor = await this.actor(req, res);
    const { q, cursor } = parse(searchQuery, query);
    return this.people.search(actor, q, cursor);
  }

  @Get('notices')
  async notices(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.people.notices(await this.actor(req, res));
  }

  @Post('notices/read')
  @HttpCode(204)
  async read(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.actor(req, res);
    await this.people.markNoticesRead(actor, new Date(parse(readBody, body).through));
  }

  @Get(':accountId')
  async profile(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    return this.people.profile(await this.actor(req, res), parse(uuid, accountId).toLowerCase());
  }
}
