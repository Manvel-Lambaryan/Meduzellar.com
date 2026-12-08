import {
  Body,
  Controller,
  Get,
  Headers,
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
import { IdentityError } from '../identity/errors.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { ProfileRoute } from '../security.js';
import type { ProfileService } from './profile.service.js';
import { onboardingAction, profilePatch } from './rules.js';
import { limits, taxonomy } from './taxonomy.js';

export const PROFILE_SERVICE = Symbol('PROFILE_SERVICE');

/** Professional profile API (`/api/v1/network`). Personal answers are `no-store`. */
@Controller('network')
@ProfileRoute()
@UseFilters(IdentityExceptionFilter)
export class ProfileController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(PROFILE_SERVICE) private readonly profiles: ProfileService,
  ) {
    this.cookies = new CookieJar(config);
  }

  private async actor(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return actor;
  }

  /** Only a person who chose User has a professional profile; Office never does. */
  private async individual(req: Request, res: Response): Promise<string> {
    const actor = await this.actor(req, res);
    if (actor.intent !== 'USER') throw new IdentityError('FORBIDDEN');
    return actor.accountId;
  }

  @Get('taxonomy')
  taxonomy(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return { ...taxonomy, limits };
  }

  /** Where the web app should lead this account; safe for every active account. */
  @Get('me/onboarding')
  async onboarding(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const actor = await this.actor(req, res);
    if (actor.intent === 'OFFICE') return { audience: 'OFFICE', state: null };
    if (actor.intent === null) return { audience: 'UNDECIDED', state: null };
    const profile = await this.profiles.read(actor.accountId);
    return { audience: 'INDIVIDUAL', state: profile.onboardingState };
  }

  @Get('me/profile')
  async read(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.profiles.read(await this.individual(req, res));
  }

  @Patch('me/profile')
  async save(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const accountId = await this.individual(req, res);
    const version = /^"?(\d{1,9})"?$/.exec(ifMatch ?? '')?.[1];
    if (version === undefined) throw new IdentityError('PRECONDITION_REQUIRED');
    return this.profiles.save(accountId, Number(version), parse(profilePatch, body));
  }

  @Post('me/profile/onboarding')
  @HttpCode(200)
  async finish(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const accountId = await this.individual(req, res);
    return this.profiles.finish(accountId, parse(onboardingAction, body).action);
  }
}
