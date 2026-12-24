/**
 * Approved answers (MA-DEC-044): reviewed answers to known questions in English, Armenian and
 * Russian. Exact matching needs no model; semantic matching uses embeddings; reference answers
 * only guide the model. Only the published version, within its dates, can be used. When
 * several match, the higher priority, then the closer, then the newer one wins.
 */
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { uuidv7 } from '../../identity/crypto.js';
import { AiError } from '../errors.js';
import type { EmbeddingProvider } from '../provider.js';
import { pipelineVersion, vectorLiteral } from '../rag/indexer.js';
import { normalizeQuestion } from '../rag/text.js';
import { tools } from '../tools/registry.js';
import { languages, type Language } from './configuration.js';
import { audit, type StudioDatabase, type Tx } from './database.js';
import { StudioError } from './errors.js';

const line = (max: number) => z.string().trim().max(max);

const localized = z.strictObject({
  question: line(500).pipe(z.string().min(3)),
  alternatives: z.array(line(500).pipe(z.string().min(2))).max(20),
  answer: z.string().trim().min(1).max(8000),
});

export const answerData = z
  .strictObject({
    intent: z
      .string()
      .max(64)
      .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
    category: line(40).pipe(z.string().min(1)),
    tags: z.array(line(30).pipe(z.string().min(1))).max(10),
    priority: z.int().min(0).max(100),
    mode: z.enum(['exact', 'semantic', 'reference']),
    kind: z.enum(['text', 'action']),
    /** Overrides the configured semantic threshold for this answer. */
    threshold: z.number().min(0.5).max(0.999).nullable(),
    effectiveFrom: z.iso.date().nullable(),
    effectiveTo: z.iso.date().nullable(),
    content: z.strictObject({
      en: localized.optional(),
      hy: localized.optional(),
      ru: localized.optional(),
    }),
    action: z
      .strictObject({ tool: z.string().max(48), args: z.record(z.string(), z.unknown()) })
      .nullable(),
  })
  .superRefine((data, context) => {
    const problem = (path: string, message: string) =>
      context.addIssue({ code: 'custom', path: [path], message });
    if (!languages.some((language) => data.content[language])) {
      problem('content', 'Add the question and answer in at least one language');
    }
    if (data.effectiveFrom && data.effectiveTo && data.effectiveFrom > data.effectiveTo) {
      problem('effectiveTo', 'Ends before it starts');
    }
    if (data.kind === 'action') {
      const tool = data.action && tools.get(data.action.tool);
      if (!tool || !tool.available) problem('action', 'Choose an available action');
      else if (!tool.input.safeParse(data.action!.args).success) {
        problem('action', 'The action arguments are not valid');
      }
    } else if (data.action) {
      problem('action', 'Only action answers have an action');
    }
  });
export type AnswerData = z.infer<typeof answerData>;

export type AnswerSummary = {
  id: string;
  status: string;
  intent: string;
  question: string;
  category: string;
  priority: number;
  mode: AnswerData['mode'];
  kind: AnswerData['kind'];
  latestVersion: number;
  publishedVersion: number | null;
  updatedAt: string;
};

export type AnswerDetails = AnswerSummary & {
  data: AnswerData;
  versions: Array<{
    version: number;
    note: string;
    createdBy: string;
    createdAt: string;
    publishedAt: string | null;
  }>;
};

export type Match = {
  answerId: string;
  intent: string;
  mode: AnswerData['mode'];
  priority: number;
  language: Language;
  matchedQuestion: string;
  /** 1 for an exact match. */
  similarity: number;
  threshold: number | null;
  data: AnswerData;
  publishedAt: Date;
};

export type Conflict = { answerId: string; question: string; priority: number };

type QuestionRow = {
  answer_id: string;
  language: Language;
  text: string;
  similarity: number;
  data: unknown;
  published_at: Date;
};

type Row = Prisma.AiAnswerGetPayload<object>;

const today = (now: Date) => now.toISOString().slice(0, 10);
const effective = (data: AnswerData, on: string) =>
  (!data.effectiveFrom || data.effectiveFrom <= on) &&
  (!data.effectiveTo || data.effectiveTo >= on);

/** Priority first, then closeness (to two decimals), then the most recently published. */
export function rankMatches(matches: readonly Match[]): Match[] {
  return [...matches].sort(
    (a, b) =>
      b.priority - a.priority ||
      Math.round(b.similarity * 100) - Math.round(a.similarity * 100) ||
      b.publishedAt.getTime() - a.publishedAt.getTime(),
  );
}

/** The answer in the person's language, else in the language of the matched question. */
export function localizedAnswer(
  data: AnswerData,
  preferred: Language,
  matched: Language,
): { language: Language; question: string; answer: string } {
  const language = data.content[preferred]
    ? preferred
    : data.content[matched]
      ? matched
      : languages.find((code) => data.content[code])!;
  const { question, answer } = data.content[language]!;
  return { language, question, answer };
}

export class AnswerService {
  private readonly log = new Logger('AiAnswers');

  constructor(
    private readonly db: StudioDatabase,
    private readonly embeddings: EmbeddingProvider | undefined,
    private readonly spendEmbeddings: (texts: number) => Promise<void>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  // ─── Matching ─────────────────────────────────────────────────────────────

  private matches(rows: readonly QuestionRow[]): Match[] {
    const on = today(this.now());
    const found = new Map<string, Match>();
    for (const row of rows) {
      const parsed = answerData.safeParse(row.data);
      if (!parsed.success || !effective(parsed.data, on)) continue;
      const existing = found.get(row.answer_id);
      if (existing && existing.similarity >= row.similarity) continue;
      found.set(row.answer_id, {
        answerId: row.answer_id,
        intent: parsed.data.intent,
        mode: parsed.data.mode,
        priority: parsed.data.priority,
        language: row.language,
        matchedQuestion: row.text,
        similarity: row.similarity,
        threshold: parsed.data.threshold,
        data: parsed.data,
        publishedAt: row.published_at,
      });
    }
    return rankMatches([...found.values()]);
  }

  /** Published answers one of whose questions is the same words as this one. */
  async exact(question: string): Promise<Match[]> {
    const normalized = normalizeQuestion(question).slice(0, 500);
    if (!normalized) return [];
    const rows = await this.db.read(
      (client) => client.$queryRaw<QuestionRow[]>`
        SELECT q.answer_id, q.language, q.text, 1::float8 AS similarity, v.data,
               COALESCE(v.published_at, v.created_at) AS published_at
          FROM custom_ai.answer_question q
          JOIN custom_ai.answer a ON a.id = q.answer_id AND a.published_version = q.version
          JOIN custom_ai.answer_version v ON v.answer_id = q.answer_id AND v.version = q.version
         WHERE a.status <> 'archived' AND q.normalized = ${normalized}
         LIMIT 50`,
    );
    return this.matches(rows).filter((match) => match.mode !== 'reference');
  }

  /** The closest published semantic and reference answers to a question's vector. */
  async similar(vector: readonly number[], model: string): Promise<Match[]> {
    const literal = vectorLiteral(vector);
    const rows = await this.db.read(
      (client) => client.$queryRaw<QuestionRow[]>`
        SELECT q.answer_id, q.language, q.text,
               (1 - (q.embedding <=> ${literal}::vector))::float8 AS similarity, v.data,
               COALESCE(v.published_at, v.created_at) AS published_at
          FROM custom_ai.answer_question q
          JOIN custom_ai.answer a ON a.id = q.answer_id AND a.published_version = q.version
          JOIN custom_ai.answer_version v ON v.answer_id = q.answer_id AND v.version = q.version
         WHERE a.status <> 'archived' AND q.embedding_model = ${model}
         ORDER BY q.embedding <=> ${literal}::vector
         LIMIT 20`,
    );
    return this.matches(rows).filter((match) => match.mode !== 'exact');
  }

  // ─── Management ───────────────────────────────────────────────────────────

  private summary(row: Row): AnswerSummary {
    return {
      id: row.id,
      status: row.status,
      intent: row.intent,
      question: row.question,
      category: row.category,
      priority: row.priority,
      mode: row.mode as AnswerData['mode'],
      kind: row.kind as AnswerData['kind'],
      latestVersion: row.latestVersion,
      publishedVersion: row.publishedVersion,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private denormalized(data: AnswerData) {
    const first = languages.map((code) => data.content[code]).find(Boolean)!;
    return {
      intent: data.intent,
      question: first.question,
      category: data.category,
      priority: data.priority,
      mode: data.mode,
      kind: data.kind,
    };
  }

  async list(filters: {
    status?: string | undefined;
    category?: string | undefined;
    q?: string | undefined;
  }): Promise<AnswerSummary[]> {
    const rows = await this.db.read((client) =>
      client.aiAnswer.findMany({
        where: {
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.category ? { category: filters.category } : {}),
          ...(filters.q
            ? {
                OR: [
                  { question: { contains: filters.q, mode: 'insensitive' } },
                  { intent: { contains: filters.q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 500,
      }),
    );
    return rows.map((row) => this.summary(row));
  }

  async get(id: string): Promise<AnswerDetails> {
    const found = await this.db.read(async (client) => {
      const row = await client.aiAnswer.findUnique({ where: { id } });
      if (!row) return undefined;
      const versions = await client.aiAnswerVersion.findMany({
        where: { answerId: id },
        orderBy: { version: 'desc' },
        take: 50,
      });
      return { row, versions };
    });
    if (!found) throw new StudioError('STUDIO_NOT_FOUND');
    const latest = found.versions.find((version) => version.version === found.row.latestVersion)!;
    return {
      ...this.summary(found.row),
      data: latest.data as unknown as AnswerData,
      versions: found.versions.map((version) => ({
        version: version.version,
        note: version.note,
        createdBy: version.createdBy,
        createdAt: version.createdAt.toISOString(),
        publishedAt: version.publishedAt?.toISOString() ?? null,
      })),
    };
  }

  async create(
    actorId: string,
    data: AnswerData,
    note = 'Created',
    seedKey?: string,
  ): Promise<AnswerDetails> {
    const id = uuidv7();
    await this.db.tx(async (tx) => {
      await tx.aiAnswer.create({
        data: {
          id,
          status: 'draft',
          latestVersion: 1,
          ...this.denormalized(data),
          seedKey: seedKey ?? null,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
      await tx.aiAnswerVersion.create({
        data: {
          answerId: id,
          version: 1,
          data: data as unknown as Prisma.InputJsonObject,
          note,
          createdBy: actorId,
        },
      });
      await audit(tx, actorId, 'answer.created', 'answer', id);
    });
    return this.get(id);
  }

  private async lock(tx: Tx, id: string): Promise<Row> {
    await tx.$queryRaw`SELECT id FROM custom_ai.answer WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.aiAnswer.findUnique({ where: { id } });
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    return row;
  }

  async update(
    actorId: string,
    id: string,
    revision: number,
    data: AnswerData,
    note: string,
  ): Promise<AnswerDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.latestVersion !== revision) throw new StudioError('REVISION_CONFLICT');
      if (row.status === 'archived')
        throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVED' });
      const version = revision + 1;
      await tx.aiAnswerVersion.create({
        data: {
          answerId: id,
          version,
          data: data as unknown as Prisma.InputJsonObject,
          note,
          createdBy: actorId,
        },
      });
      await tx.aiAnswer.update({
        where: { id },
        data: {
          ...this.denormalized(data),
          status: 'draft',
          latestVersion: version,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      await audit(tx, actorId, 'answer.updated', 'answer', id, { version });
    });
    return this.get(id);
  }

  async submit(actorId: string, id: string): Promise<AnswerDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'draft') throw new StudioError('STATE_CONFLICT');
      await tx.aiAnswer.update({
        where: { id },
        data: { status: 'review', updatedBy: actorId, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'answer.submitted', 'answer', id);
    });
    return this.get(id);
  }

  /** Other published answers asking the same words; priority decides between them. */
  async conflicts(id: string, data: AnswerData): Promise<Conflict[]> {
    const normalized = languages.flatMap((code) => {
      const content = data.content[code];
      return content
        ? [content.question, ...content.alternatives].map(normalizeQuestion).filter(Boolean)
        : [];
    });
    if (!normalized.length) return [];
    const rows = await this.db.read(
      (client) => client.$queryRaw<Array<{ id: string; question: string; priority: number }>>`
        SELECT DISTINCT a.id, a.question, (v.data->>'priority')::int AS priority
          FROM custom_ai.answer_question q
          JOIN custom_ai.answer a ON a.id = q.answer_id AND a.published_version = q.version
          JOIN custom_ai.answer_version v ON v.answer_id = q.answer_id AND v.version = q.version
         WHERE a.id <> ${id}::uuid AND a.status <> 'archived'
           AND q.normalized IN (${Prisma.join(normalized.map((value) => value.slice(0, 500)))})
         LIMIT 20`,
    );
    return rows.map((row) => ({
      answerId: row.id,
      question: row.question,
      priority: row.priority,
    }));
  }

  /**
   * Publishes a version: its questions replace the answer's searchable questions at once.
   * Semantic and reference answers need embeddings; exact ones do not.
   */
  async publish(
    actorId: string,
    id: string,
    version: number,
  ): Promise<AnswerDetails & { conflicts: Conflict[] }> {
    const found = await this.db.read(async (client) => ({
      row: await client.aiAnswer.findUnique({ where: { id } }),
      version: await client.aiAnswerVersion.findUnique({
        where: { answerId_version: { answerId: id, version } },
        select: { data: true },
      }),
    }));
    if (!found.row || !found.version) throw new StudioError('STUDIO_NOT_FOUND');
    if (found.row.latestVersion !== version) throw new StudioError('REVISION_CONFLICT');
    if (found.row.status === 'archived') {
      throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVED' });
    }
    const data = answerData.parse(found.version.data);
    const questions = languages.flatMap((language) => {
      const content = data.content[language];
      if (!content) return [];
      return [...new Set([content.question, ...content.alternatives])].map((text) => ({
        id: uuidv7(),
        language,
        text,
        normalized: normalizeQuestion(text).slice(0, 500),
      }));
    });
    let vectors: number[][] | undefined;
    if (data.mode !== 'exact') {
      if (!this.embeddings) {
        throw new StudioError('INDEXING_FAILED', { reason: 'EMBEDDINGS_NOT_CONFIGURED' });
      }
      try {
        await this.spendEmbeddings(questions.length);
        // Both sides of question matching use the query form.
        vectors = await this.embeddings.embed(questions, 'query');
      } catch (error) {
        const reason = error instanceof AiError ? error.code : 'AI_UNAVAILABLE';
        this.log.warn(`Answer indexing failed: ${reason}`);
        throw new StudioError('INDEXING_FAILED', { reason });
      }
    }
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.latestVersion !== version) throw new StudioError('REVISION_CONFLICT');
      await tx.aiAnswerQuestion.deleteMany({ where: { answerId: id } });
      const rows = questions.map((question, index) => ({
        ...question,
        answer_id: id,
        version,
        embedding: vectors ? vectorLiteral(vectors[index]!) : null,
        embedding_model: vectors ? this.embeddings!.model : null,
      }));
      await tx.$executeRaw`
        INSERT INTO custom_ai.answer_question
          (id, answer_id, version, language, text, normalized, embedding, embedding_model)
        SELECT id, answer_id, version, language, text, normalized, embedding, embedding_model
          FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(
            id uuid, answer_id uuid, version int, language text, text text, normalized text,
            embedding vector(768), embedding_model text)`;
      await tx.aiAnswer.update({
        where: { id },
        data: {
          ...this.denormalized(data),
          status: 'published',
          publishedVersion: version,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      await tx.aiAnswerVersion.update({
        where: { answerId_version: { answerId: id, version } },
        data: { publishedAt: new Date() },
      });
      await audit(tx, actorId, 'answer.published', 'answer', id, {
        version,
        pipeline: pipelineVersion,
      });
    });
    return { ...(await this.get(id)), conflicts: await this.conflicts(id, data) };
  }

  async restore(
    actorId: string,
    id: string,
    version: number,
    publish: boolean,
  ): Promise<AnswerDetails> {
    const found = await this.db.read(async (client) => ({
      row: await client.aiAnswer.findUnique({ where: { id } }),
      version: await client.aiAnswerVersion.findUnique({
        where: { answerId_version: { answerId: id, version } },
        select: { data: true },
      }),
    }));
    if (!found.row || !found.version) throw new StudioError('STUDIO_NOT_FOUND');
    const updated = await this.update(
      actorId,
      id,
      found.row.latestVersion,
      answerData.parse(found.version.data),
      `Restored version ${version}`,
    );
    return publish ? this.publish(actorId, id, updated.latestVersion) : updated;
  }

  async archive(actorId: string, id: string): Promise<AnswerDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status === 'archived') throw new StudioError('STATE_CONFLICT');
      await tx.aiAnswerQuestion.deleteMany({ where: { answerId: id } });
      await tx.aiAnswer.update({
        where: { id },
        data: {
          status: 'archived',
          publishedVersion: null,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      await audit(tx, actorId, 'answer.archived', 'answer', id);
    });
    return this.get(id);
  }

  async unarchive(actorId: string, id: string): Promise<AnswerDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'archived') throw new StudioError('STATE_CONFLICT');
      await tx.aiAnswer.update({
        where: { id },
        data: { status: 'draft', updatedBy: actorId, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'answer.unarchived', 'answer', id);
    });
    return this.get(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.publishedVersion !== null) {
        throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVE_FIRST' });
      }
      await tx.aiAnswer.delete({ where: { id } });
      await audit(tx, actorId, 'answer.deleted', 'answer', id);
    });
  }
}
