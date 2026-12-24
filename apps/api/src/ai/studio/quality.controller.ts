/** AI Studio: playground, evaluation cases and runs, analytics and starter content. */
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { IDENTITY_ACTORS, type IdentityActors } from '../../identity/actor.js';
import type { IdentityConfig } from '../../identity/identity.config.js';
import { IDENTITY_CONFIG, parse } from '../../identity/identity.controller.js';
import type { RateLimits } from '../../identity/protection.js';
import { AiRoute } from '../../security.js';
import { freeTierModels } from '../ai.config.js';
import { AiExceptionFilter } from '../ai.errors.filter.js';
import { AI_LIMITS } from '../ai.tokens.js';
import { chatRequest } from '../rules.js';
import { analytics } from './analytics.js';
import type { Studio } from './container.js';
import { testCaseInput } from './evaluation.js';
import { rehearse } from './rehearsal.js';
import { importStarterContent } from './seed.js';
import { STUDIO, StudioBase } from './studio.base.js';

const uuid = z.uuid();

@Controller('ai/studio')
@AiRoute()
@UseFilters(AiExceptionFilter)
export class StudioQualityController extends StudioBase {
  constructor(
    @Inject(IDENTITY_CONFIG) identity: IdentityConfig,
    @Inject(IDENTITY_ACTORS) actors: IdentityActors,
    @Inject(STUDIO) studio: Studio,
    @Inject(AI_LIMITS) limits: RateLimits,
  ) {
    super(identity, actors, studio, limits);
  }

  @Post('playground')
  async playground(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const input = parse(
      z.strictObject({
        messages: chatRequest.shape.messages,
        config: z.union([z.enum(['draft', 'live']), z.int().min(0)]),
        model: z.enum(freeTierModels).optional(),
        includeInternal: z.boolean().default(false),
        useAnswers: z.boolean().default(true),
        useRetrieval: z.boolean().default(true),
      }),
      body,
    );
    let target;
    if (input.config === 'draft') {
      target = { config: (await this.studio.configuration.draft()).config, release: 0 };
    } else if (input.config === 'live') {
      target = await this.studio.configuration.live();
    } else {
      target = {
        config: await this.studio.configuration.release(input.config),
        release: input.config,
      };
    }
    return rehearse(this.studio.rehearsal, {
      ...target,
      messages: input.messages,
      caller: { accountId: actor.accountId, intent: actor.intent, role: actor.role },
      includeInternal: input.includeInternal,
      useAnswers: input.useAnswers,
      useRetrieval: input.useRetrieval,
      model: input.model,
      purpose: 'playground',
    });
  }

  @Get('cases')
  async cases(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'viewer');
    return { cases: await this.studio.evaluation.cases() };
  }

  @Post('cases')
  async createCase(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    return this.studio.evaluation.saveCase(actor.accountId, parse(testCaseInput, body));
  }

  @Put('cases/:id')
  async updateCase(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    return this.studio.evaluation.saveCase(
      actor.accountId,
      parse(testCaseInput, body),
      parse(uuid, id),
    );
  }

  @Delete('cases/:id')
  async removeCase(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const actor = await this.require(req, res, 'admin');
    await this.studio.evaluation.removeCase(actor.accountId, parse(uuid, id));
    return { removed: true };
  }

  @Get('evaluations')
  async runs(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'viewer');
    return { runs: await this.studio.evaluation.runs() };
  }

  @Get('evaluations/:id')
  async run(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    await this.require(req, res, 'viewer');
    return this.studio.evaluation.run(parse(uuid, id));
  }

  @Post('evaluations')
  async start(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const { target } = parse(z.strictObject({ target: z.enum(['draft', 'live']) }), body);
    return this.studio.evaluation.start(actor.accountId, target);
  }

  @Get('analytics')
  async analytics(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    await this.require(req, res, 'viewer');
    const { days } = parse(
      z.strictObject({ days: z.enum(['1', '7', '30', '90']).default('7') }),
      query,
    );
    const { config } = await this.studio.configuration.live();
    return analytics(this.studio.db, Number(days), config.model.pricing);
  }

  @Post('seed')
  async seed(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const { publish } = parse(z.strictObject({ publish: z.boolean() }), body);
    return importStarterContent(actor.accountId, this.studio.db, this.studio, publish);
  }
}
