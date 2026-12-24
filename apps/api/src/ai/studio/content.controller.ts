/** AI Studio: knowledge base, retrieval debugging, approved answers and feedback review. */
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
import { AiExceptionFilter } from '../ai.errors.filter.js';
import { AI_LIMITS } from '../ai.tokens.js';
import { uploadLimits } from '../rag/extract.js';
import { retrieve } from '../rag/retrieval.js';
import { detectLanguage } from '../rag/text.js';
import { answerData, localizedAnswer } from './answers.js';
import type { Studio } from './container.js';
import { StudioError } from './errors.js';
import { feedbackKinds, feedbackReview, feedbackStatuses } from './feedback.js';
import { documentFields, documentInput, featureStatuses } from './knowledge.js';
import { STUDIO, StudioBase } from './studio.base.js';

const uuid = z.uuid();
const note = z.string().trim().max(500).default('');
const version = z.int().min(1);
const optional = z.string().trim().max(120).optional();
const filters = z.strictObject({
  status: optional,
  category: optional,
  language: optional,
  visibility: optional,
  q: optional,
});
/** Upload metadata travels in the query; the file is the raw body. */
const uploadQuery = z.strictObject({
  name: z.string().trim().min(1).max(200),
  title: z.string().trim().min(2).max(200),
  category: z.string().trim().min(1).max(40),
  tags: z.string().max(400).default(''),
  language: z.enum(['en', 'hy', 'ru', 'mixed']),
  visibility: z.enum(['members', 'internal']),
  featureStatus: z.enum(featureStatuses).optional(),
});

@Controller('ai/studio')
@AiRoute()
@UseFilters(AiExceptionFilter)
export class StudioContentController extends StudioBase {
  constructor(
    @Inject(IDENTITY_CONFIG) identity: IdentityConfig,
    @Inject(IDENTITY_ACTORS) actors: IdentityActors,
    @Inject(STUDIO) studio: Studio,
    @Inject(AI_LIMITS) limits: RateLimits,
  ) {
    super(identity, actors, studio, limits);
  }

  // ─── Knowledge base ─────────────────────────────────────────────────────

  @Get('knowledge')
  async documents(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    await this.require(req, res, 'viewer');
    return { documents: await this.studio.knowledge.list(parse(filters, query)) };
  }

  @Post('knowledge')
  async createDocument(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const input = parse(z.strictObject({ document: documentInput, note }), body);
    return this.studio.knowledge.create(actor.accountId, input.document, input.note || 'Created');
  }

  @Post('knowledge/upload')
  async upload(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    if (!Buffer.isBuffer(body)) throw new StudioError('STUDIO_INVALID', { reason: 'NO_FILE' });
    if (body.length > uploadLimits.bytes) throw new StudioError('FILE_TOO_LARGE');
    const { name, tags, featureStatus, ...rest } = parse(uploadQuery, query);
    const fields = parse(documentFields, {
      ...rest,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      featureStatus: featureStatus ?? null,
      sourceType: 'upload',
    });
    return this.studio.knowledge.upload(actor.accountId, name, body, fields);
  }

  @Get('knowledge/:id')
  async document(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    await this.require(req, res, 'viewer');
    return this.studio.knowledge.get(parse(uuid, id));
  }

  @Put('knowledge/:id')
  async updateDocument(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const input = parse(z.strictObject({ revision: version, document: documentInput, note }), body);
    return this.studio.knowledge.update(
      actor.accountId,
      parse(uuid, id),
      input.revision,
      input.document,
      input.note || 'Edited',
    );
  }

  @Post('knowledge/:id/publish')
  async publishDocument(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const input = parse(z.strictObject({ version }), body);
    return this.studio.knowledge.publish(actor.accountId, parse(uuid, id), input.version);
  }

  @Post('knowledge/:id/restore')
  async restoreDocument(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = parse(z.strictObject({ version, publish: z.boolean() }), body);
    const actor = await this.require(req, res, input.publish ? 'admin' : 'editor');
    return this.studio.knowledge.restore(
      actor.accountId,
      parse(uuid, id),
      input.version,
      input.publish,
    );
  }

  @Post('knowledge/:id/:action')
  async documentAction(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('action') action: string,
  ) {
    const name = parse(z.enum(['submit', 'reindex', 'reprocess', 'archive', 'unarchive']), action);
    const needed = name === 'reindex' || name === 'archive' ? 'admin' : 'editor';
    const actor = await this.require(req, res, needed);
    return this.studio.knowledge[name](actor.accountId, parse(uuid, id));
  }

  @Delete('knowledge/:id')
  async removeDocument(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const actor = await this.require(req, res, 'admin');
    await this.studio.knowledge.remove(actor.accountId, parse(uuid, id));
    return { removed: true };
  }

  /** What retrieval would give the model for a question, and why. */
  @Post('retrieval/test')
  async testRetrieval(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.require(req, res, 'editor');
    const input = parse(
      z.strictObject({
        question: z.string().trim().min(1).max(4000),
        includeInternal: z.boolean().default(false),
        source: z.enum(['draft', 'live']).default('live'),
      }),
      body,
    );
    const config =
      input.source === 'draft'
        ? (await this.studio.configuration.draft()).config
        : (await this.studio.configuration.live()).config;
    let vector: number[] | undefined;
    let embeddingError: string | null = null;
    if (this.studio.embeddings) {
      try {
        await this.studio.spendEmbeddings(1);
        [vector] = await this.studio.embeddings.embed([{ text: input.question }], 'query');
      } catch (error) {
        embeddingError = (error as { code?: string }).code ?? 'AI_UNAVAILABLE';
      }
    }
    const request = {
      question: input.question,
      visibility: input.includeInternal
        ? (['members', 'internal'] as const)
        : (['members'] as const),
      settings: { ...config.retrieval, enabled: true },
    };
    let retrieval = await retrieve(this.studio.db, {
      ...request,
      ...(vector ? { vector: { values: vector, model: this.studio.embeddings!.model } } : {}),
    });
    if (vector && !retrieval.passages.length) retrieval = await retrieve(this.studio.db, request);
    return {
      embeddingConfigured: this.studio.embeddings !== undefined,
      embeddingError,
      settings: config.retrieval,
      retrieval,
    };
  }

  // ─── Approved answers ───────────────────────────────────────────────────

  @Get('answers')
  async answers(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    await this.require(req, res, 'viewer');
    return { answers: await this.studio.answers.list(parse(filters, query)) };
  }

  @Post('answers')
  async createAnswer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const input = parse(z.strictObject({ data: answerData, note }), body);
    return this.studio.answers.create(actor.accountId, input.data, input.note || 'Created');
  }

  /** Which approved answer a question gets, with every candidate and why. */
  @Post('answers/match')
  async match(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    await this.require(req, res, 'editor');
    const { question } = parse(
      z.strictObject({ question: z.string().trim().min(1).max(4000) }),
      body,
    );
    const { config } = await this.studio.configuration.live();
    const language = detectLanguage(question);
    const exact = await this.studio.answers.exact(question);
    let similar: Awaited<ReturnType<Studio['answers']['similar']>> = [];
    let embeddingError: string | null = null;
    if (this.studio.embeddings) {
      try {
        await this.studio.spendEmbeddings(1);
        const [vector] = await this.studio.embeddings.embed([{ text: question }], 'query');
        similar = await this.studio.answers.similar(vector!, this.studio.embeddings.model);
      } catch (error) {
        embeddingError = (error as { code?: string }).code ?? 'AI_UNAVAILABLE';
      }
    }
    const semantic = similar.find(
      (m) =>
        m.mode === 'semantic' && m.similarity >= (m.threshold ?? config.answers.semanticThreshold),
    );
    const chosen = exact[0] ?? semantic;
    const summary = (m: (typeof exact)[number]) => ({
      answerId: m.answerId,
      intent: m.intent,
      mode: m.mode,
      priority: m.priority,
      language: m.language,
      matchedQuestion: m.matchedQuestion,
      similarity: m.similarity,
      threshold: m.threshold ?? config.answers.semanticThreshold,
    });
    return {
      language,
      embeddingConfigured: this.studio.embeddings !== undefined,
      embeddingError,
      chosen: chosen
        ? {
            ...summary(chosen),
            why: exact[0] ? 'EXACT' : 'SEMANTIC',
            answer: localizedAnswer(chosen.data, language, chosen.language),
            action: chosen.data.action,
          }
        : null,
      exact: exact.map(summary),
      similar: similar.map(summary),
      referenceThreshold: config.answers.referenceThreshold,
    };
  }

  @Get('answers/:id')
  async answer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    await this.require(req, res, 'viewer');
    return this.studio.answers.get(parse(uuid, id));
  }

  @Put('answers/:id')
  async updateAnswer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    const input = parse(z.strictObject({ revision: version, data: answerData, note }), body);
    return this.studio.answers.update(
      actor.accountId,
      parse(uuid, id),
      input.revision,
      input.data,
      input.note || 'Edited',
    );
  }

  @Post('answers/:id/publish')
  async publishAnswer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'admin');
    const input = parse(z.strictObject({ version }), body);
    return this.studio.answers.publish(actor.accountId, parse(uuid, id), input.version);
  }

  @Post('answers/:id/restore')
  async restoreAnswer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = parse(z.strictObject({ version, publish: z.boolean() }), body);
    const actor = await this.require(req, res, input.publish ? 'admin' : 'editor');
    return this.studio.answers.restore(
      actor.accountId,
      parse(uuid, id),
      input.version,
      input.publish,
    );
  }

  @Post('answers/:id/:action')
  async answerAction(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('action') action: string,
  ) {
    const name = parse(z.enum(['submit', 'archive', 'unarchive']), action);
    const actor = await this.require(req, res, name === 'archive' ? 'admin' : 'editor');
    return this.studio.answers[name](actor.accountId, parse(uuid, id));
  }

  @Delete('answers/:id')
  async removeAnswer(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const actor = await this.require(req, res, 'admin');
    await this.studio.answers.remove(actor.accountId, parse(uuid, id));
    return { removed: true };
  }

  // ─── Feedback center ────────────────────────────────────────────────────

  @Get('feedback')
  async feedback(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Query() query: unknown,
  ) {
    await this.require(req, res, 'viewer');
    const input = parse(
      z.strictObject({
        status: z.enum(feedbackStatuses).optional(),
        kind: z.enum(feedbackKinds).optional(),
      }),
      query,
    );
    return { feedback: await this.studio.feedback.list(input) };
  }

  @Put('feedback/:id')
  async review(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const actor = await this.require(req, res, 'editor');
    return this.studio.feedback.review(
      actor.accountId,
      parse(uuid, id),
      parse(feedbackReview, body),
    );
  }

  @Post('feedback/:id/:target')
  async fromFeedback(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('target') target: string,
  ) {
    const actor = await this.require(req, res, 'editor');
    const name = parse(z.enum(['answer', 'article']), target);
    return name === 'answer'
      ? this.studio.feedback.createAnswer(actor.accountId, parse(uuid, id))
      : this.studio.feedback.createArticle(actor.accountId, parse(uuid, id));
  }
}
