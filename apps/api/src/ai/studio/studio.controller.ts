/** AI Studio: overview, configuration and releases, models, members, audit and tools. */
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
import { freeTierModels, type AiConfig } from '../ai.config.js';
import { AiExceptionFilter } from '../ai.errors.filter.js';
import { AI_CONFIG, AI_LIMITS } from '../ai.tokens.js';
import { AiError } from '../errors.js';
import { checkModel } from '../gemini.provider.js';
import { providerCatalog } from '../providers.js';
import { pages, parametersOf, tools } from '../tools/registry.js';
import { atLeast } from './access.js';
import { checkConfiguration, diffConfigurations } from './checks.js';
import {
  categoryNames,
  instructionCategories,
  languageNames,
  releaseConfig,
} from './configuration.js';
import type { Studio } from './container.js';
import { previewInstruction } from './rehearsal.js';
import { STUDIO, StudioBase } from './studio.base.js';

const note = z.string().trim().max(500).default('');
const revision = z.strictObject({ revision: z.int().min(1) });
const releaseNumber = z.coerce.number().int().min(0);
const version = z.union([z.literal('draft'), releaseNumber]);
const uuid = z.uuid();

@Controller('ai/studio')
@AiRoute()
@UseFilters(AiExceptionFilter)
export class StudioController extends StudioBase {
  constructor(
    @Inject(IDENTITY_CONFIG) identity: IdentityConfig,
    @Inject(IDENTITY_ACTORS) actors: IdentityActors,
    @Inject(STUDIO) studio: Studio,
    @Inject(AI_LIMITS) limits: RateLimits,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {
    super(identity, actors, studio, limits);
  }

  /** Any signed-in person learns their own id and studio role. */
  @Get('me')
  async me(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const actor = await this.account(req, res);
    return { accountId: actor.accountId, role: await this.studio.access.role(actor.accountId) };
  }

  @Get('overview')
  async overview(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const actor = await this.require(req, res, 'viewer');
    const [live, draft, documents, answers, feedback, cases, runs] = await Promise.all([
      this.studio.configuration.live(),
      this.studio.configuration.draft(),
      this.studio.knowledge.list(),
      this.studio.answers.list({}),
      this.studio.feedback.list({ status: 'new' }),
      this.studio.evaluation.cases(),
      this.studio.evaluation.runs(),
    ]);
    const published = documents.filter(
      (d) => d.publishedVersion !== null && d.status !== 'archived',
    );
    return {
      role: actor.role,
      name: live.config.identity.name,
      release: live.release,
      draft: {
        status: draft.status,
        changes: diffConfigurations(live.config, draft.config).length,
      },
      model: {
        configured: this.config.apiKey !== undefined,
        model: live.release ? live.config.model.model : this.config.model,
        embeddingModel: this.config.studio!.embeddingModel,
      },
      knowledge: {
        published: published.length,
        passages: published.reduce((total, d) => total + d.passages, 0),
        drafts: documents.filter((d) => d.status === 'draft' || d.status === 'review').length,
        needReindex: published.filter((d) => d.stale || d.indexState === 'failed').length,
      },
      answers: {
        published: answers.filter((a) => a.publishedVersion !== null && a.status !== 'archived')
          .length,
        drafts: answers.filter((a) => a.status === 'draft' || a.status === 'review').length,
      },
      feedback: { new: feedback.length },
      evaluation: { cases: cases.filter((c) => c.active).length, lastRun: runs[0] ?? null },
    };
  }

  // ─── Configuration ───────────────────────────────────────────────────────

  @Get('config')
  async configuration(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'viewer');
    const [live, draft] = await Promise.all([
      this.studio.configuration.live(),
      this.studio.configuration.draft(),
    ]);
    return {
      live,
      draft,
      changes: diffConfigurations(live.config, draft.config),
      findings: await this.studio.configuration.findings(draft.config, draft.revision),
      options: {
        categories: instructionCategories.map((id) => ({ id, name: categoryNames[id] })),
        languages: Object.entries(languageNames).map(([id, name]) => ({ id, name })),
        models: freeTierModels,
      },
    };
  }

  @Put('config/draft')
  async saveDraft(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const { revision: from, config } = parse(
      z.strictObject({ revision: z.int().min(1), config: releaseConfig }),
      body,
    );
    const draft = await this.studio.configuration.saveDraft(actor.accountId, from, config);
    return {
      draft,
      findings: await this.studio.configuration.findings(draft.config, draft.revision),
    };
  }

  @Post('config/submit')
  async submit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const { revision: from } = parse(revision, body);
    return { draft: await this.studio.configuration.submitDraft(actor.accountId, from) };
  }

  @Post('config/discard')
  async discard(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const { revision: from } = parse(revision, body);
    return { draft: await this.studio.configuration.discardDraft(actor.accountId, from) };
  }

  @Post('config/publish')
  async publish(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const input = parse(z.strictObject({ revision: z.int().min(1), note }), body);
    const live = await this.studio.configuration.publish(
      actor.accountId,
      input.revision,
      input.note,
    );
    return { release: live.release };
  }

  @Post('config/preview')
  async preview(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.require(req, res, 'editor');
    const { config } = parse(z.strictObject({ config: releaseConfig }), body);
    return { instruction: previewInstruction(config), findings: checkConfiguration(config) };
  }

  @Get('releases')
  async releases(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'viewer');
    const live = await this.studio.configuration.live();
    return { live: live.release, releases: await this.studio.configuration.releases() };
  }

  @Get('releases/compare')
  async compare(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    await this.require(req, res, 'viewer');
    const { from, to } = parse(z.strictObject({ from: version, to: version }), query);
    return { changes: await this.studio.configuration.changes(from, to) };
  }

  @Get('releases/:number')
  async release(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('number') number: string,
  ) {
    await this.require(req, res, 'viewer');
    const at = parse(releaseNumber, number);
    return { number: at, config: await this.studio.configuration.release(at) };
  }

  @Post('releases/:number/rollback')
  async rollback(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('number') number: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const input = parse(z.strictObject({ note }), body);
    const live = await this.studio.configuration.rollback(
      actor.accountId,
      parse(releaseNumber, number),
      input.note,
    );
    return { release: live.release };
  }

  // ─── Model settings ─────────────────────────────────────────────────────

  @Get('models')
  async models(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'viewer');
    const live = await this.studio.configuration.live();
    return {
      providers: providerCatalog,
      keyConfigured: this.config.apiKey !== undefined,
      embeddingModel: this.config.studio!.embeddingModel,
      limits: {
        monthlyMessages: this.config.monthlyMessages,
        dailyRequests: this.config.dailyRequests,
        maxOutputTokens: this.config.maxOutputTokens,
        dailyEmbeddings: this.config.studio!.dailyEmbeddings,
      },
      model: live.release ? live.config.model.model : this.config.model,
    };
  }

  @Post('models/check')
  async check(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.require(req, res, 'editor');
    const { model } = parse(z.strictObject({ model: z.enum(freeTierModels) }), body);
    if (!this.config.apiKey) return { available: false, code: 'AI_NOT_CONFIGURED' };
    try {
      await checkModel({ apiKey: this.config.apiKey, baseUrl: this.config.baseUrl }, model);
      return { available: true };
    } catch (error) {
      return { available: false, code: error instanceof AiError ? error.code : 'AI_UNAVAILABLE' };
    }
  }

  // ─── Security and permissions ───────────────────────────────────────────

  @Get('members')
  async members(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'admin');
    return { members: await this.studio.access.members() };
  }

  @Put('members/:accountId')
  async setMember(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'owner');
    const { role } = parse(z.strictObject({ role: z.enum(['admin', 'editor', 'viewer']) }), body);
    await this.studio.access.setMember(actor.accountId, parse(uuid, accountId), role);
    return { members: await this.studio.access.members() };
  }

  @Delete('members/:accountId')
  async removeMember(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('accountId') accountId: string,
  ) {
    const actor = await this.require(req, res, 'owner');
    await this.studio.access.removeMember(actor.accountId, parse(uuid, accountId));
    return { members: await this.studio.access.members() };
  }

  @Get('audit')
  async audit(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'admin');
    const events = await this.studio.db.read((client) =>
      client.aiAuditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 200 }),
    );
    return { events };
  }

  // ─── Tools & Actions ────────────────────────────────────────────────────

  @Get('tools')
  async toolList(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const actor = await this.require(req, res, 'viewer');
    const policies = await this.studio.tools.policies();
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const counts = await this.studio.db.read((client) =>
      client.aiToolAction.groupBy({
        by: ['tool', 'status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
    );
    return {
      canEdit: atLeast(actor.role, 'admin'),
      tools: [...tools.values()].map((tool) => ({
        id: tool.id,
        title: tool.title,
        description: tool.description,
        risk: tool.risk,
        available: tool.available,
        sample: tool.sample === true,
        mayStartChat: tool.mayStartChat === true,
        output: tool.output,
        parameters: parametersOf(tool),
        ...policies.get(tool.id)!,
        recent: Object.fromEntries(
          counts.filter((c) => c.tool === tool.id).map((c) => [c.status, c._count._all]),
        ),
      })),
      pages: Object.entries(pages).map(([id, page]) => ({ id, ...page })),
    };
  }

  @Put('tools/:id')
  async updateTool(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const change = parse(
      z.strictObject({
        enabled: z.boolean().optional(),
        audience: z.enum(['everyone', 'office', 'studio']).optional(),
        confirm: z.boolean().optional(),
      }),
      body,
    );
    const defined = Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined));
    await this.studio.tools.setPolicy(actor.accountId, id, defined);
    return { tool: id, policy: (await this.studio.tools.policies()).get(id) };
  }

  /** A dry run: validates and authorizes as for this account; nothing runs or is recorded. */
  @Post('tools/:id/test')
  async testTool(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const { args } = parse(z.strictObject({ args: z.record(z.string(), z.unknown()) }), body);
    const proposal = await this.studio.tools.propose(
      { accountId: actor.accountId, intent: actor.intent, role: actor.role },
      { name: id.slice(0, 48), args },
      'evaluation',
      false,
    );
    return proposal.ok
      ? { allowed: true, confirm: proposal.action.confirm, args: proposal.action.args }
      : { allowed: false, reason: proposal.reason };
  }

  @Get('tools-history')
  async toolHistory(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.require(req, res, 'admin');
    const rows = await this.studio.db.read((client) =>
      client.aiToolAction.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    );
    return {
      actions: rows.map(({ accountId, expiresAt, updatedAt, ...row }) => ({
        ...row,
        userRef: this.studio.usage.userRef(accountId).slice(0, 10),
        updatedAt,
        expiresAt,
      })),
    };
  }
}
