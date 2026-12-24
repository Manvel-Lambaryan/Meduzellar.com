/**
 * Ratings and reports of answers (MA-DEC-044). A person sends the question and answer by
 * choosing to rate or report them; nothing else is kept. Reviewing feedback can create an
 * approved answer or a knowledge article; nothing trains a model.
 */
import { z } from 'zod';
import { uuidv7 } from '../../identity/crypto.js';
import { detectLanguage, normalizeQuestion } from '../rag/text.js';
import type { AnswerData, AnswerDetails, AnswerService } from './answers.js';
import { audit, type StudioDatabase } from './database.js';
import { StudioError } from './errors.js';
import type { DocumentDetails, KnowledgeService } from './knowledge.js';

export const feedbackKinds = ['up', 'down', 'incorrect', 'poor'] as const;
export const feedbackStatuses = ['new', 'reviewing', 'resolved', 'dismissed'] as const;

export const feedbackInput = z.strictObject({
  kind: z.enum(feedbackKinds),
  question: z.string().trim().min(1).max(4000),
  answer: z.string().trim().min(1).max(32_000),
  comment: z.string().trim().max(1000).default(''),
  sources: z
    .array(z.strictObject({ id: z.uuid(), title: z.string().max(200) }))
    .max(12)
    .default([]),
});
export type FeedbackInput = z.infer<typeof feedbackInput>;

export const feedbackReview = z.strictObject({
  status: z.enum(feedbackStatuses),
  note: z.string().trim().max(1000),
  correction: z.string().trim().max(8000).nullable(),
});
export type FeedbackReview = z.infer<typeof feedbackReview>;

export type FeedbackView = {
  id: string;
  kind: FeedbackInput['kind'];
  status: (typeof feedbackStatuses)[number];
  question: string;
  answer: string;
  comment: string;
  language: string;
  release: number | null;
  sources: Array<{ id: string; title: string }>;
  correction: string | null;
  note: string;
  answerId: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

type Row = {
  id: string;
  kind: string;
  status: string;
  question: string;
  answer: string;
  comment: string;
  language: string;
  release: number | null;
  sources: unknown;
  correction: string | null;
  note: string;
  answerId: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
};

const view = (row: Row): FeedbackView => ({
  id: row.id,
  kind: row.kind as FeedbackView['kind'],
  status: row.status as FeedbackView['status'],
  question: row.question,
  answer: row.answer,
  comment: row.comment,
  language: row.language,
  release: row.release,
  sources: row.sources as FeedbackView['sources'],
  correction: row.correction,
  note: row.note,
  answerId: row.answerId,
  createdAt: row.createdAt.toISOString(),
  reviewedAt: row.reviewedAt?.toISOString() ?? null,
});

/** A short intent name from a question, for approved answers made from feedback. */
export const intentFrom = (question: string) =>
  normalizeQuestion(question)
    .replace(/[^a-z0-9 ]/g, '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 5)
    .join('.')
    .slice(0, 48) || 'feedback';

export class FeedbackService {
  constructor(
    private readonly db: StudioDatabase,
    private readonly answers: AnswerService,
    private readonly knowledge: KnowledgeService,
  ) {}

  async submit(accountId: string, input: FeedbackInput, release: number): Promise<{ id: string }> {
    const id = uuidv7();
    await this.db.read((client) =>
      client.aiFeedback.create({
        data: {
          id,
          accountId,
          kind: input.kind,
          status: 'new',
          question: input.question,
          answer: input.answer,
          comment: input.comment,
          language: detectLanguage(input.question),
          release,
          sources: input.sources,
        },
      }),
    );
    return { id };
  }

  async list(filters: {
    status?: string | undefined;
    kind?: string | undefined;
  }): Promise<FeedbackView[]> {
    const rows = await this.db.read((client) =>
      client.aiFeedback.findMany({
        where: {
          ...(filters.status ? { status: filters.status } : {}),
          ...(filters.kind ? { kind: filters.kind } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    );
    return rows.map(view);
  }

  async get(id: string): Promise<FeedbackView> {
    const row = await this.db.read((client) => client.aiFeedback.findUnique({ where: { id } }));
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    return view(row);
  }

  async review(actorId: string, id: string, review: FeedbackReview): Promise<FeedbackView> {
    await this.db.tx(async (tx) => {
      const changed = await tx.aiFeedback.updateMany({
        where: { id },
        data: { ...review, reviewedBy: actorId, reviewedAt: new Date() },
      });
      if (!changed.count) throw new StudioError('STUDIO_NOT_FOUND');
      await audit(tx, actorId, 'feedback.reviewed', 'feedback', id, { status: review.status });
    });
    return this.get(id);
  }

  /** A draft approved answer from the correction (or the answer) of this feedback. */
  async createAnswer(actorId: string, id: string): Promise<AnswerDetails> {
    const feedback = await this.get(id);
    const language =
      feedback.language === 'hy' || feedback.language === 'ru' ? feedback.language : 'en';
    const data: AnswerData = {
      intent: intentFrom(feedback.question),
      category: 'feedback',
      tags: [],
      priority: 50,
      mode: 'exact',
      kind: 'text',
      threshold: null,
      effectiveFrom: null,
      effectiveTo: null,
      content: {
        [language]: {
          question: feedback.question.slice(0, 500),
          alternatives: [],
          answer: (feedback.correction || feedback.answer).slice(0, 8000),
        },
      },
      action: null,
    };
    const answer = await this.answers.create(actorId, data, 'From feedback');
    await this.db.tx(async (tx) => {
      await tx.aiFeedback.update({
        where: { id },
        data: {
          answerId: answer.id,
          status: 'reviewing',
          reviewedBy: actorId,
          reviewedAt: new Date(),
        },
      });
      await audit(tx, actorId, 'feedback.answer_created', 'feedback', id);
    });
    return answer;
  }

  /** A draft knowledge article from the correction of this feedback. */
  async createArticle(actorId: string, id: string): Promise<DocumentDetails> {
    const feedback = await this.get(id);
    if (!feedback.correction) {
      throw new StudioError('STATE_CONFLICT', { reason: 'ADD_A_CORRECTION_FIRST' });
    }
    const language =
      feedback.language === 'hy' || feedback.language === 'ru' ? feedback.language : 'en';
    return this.knowledge.create(
      actorId,
      {
        title: feedback.question.slice(0, 200),
        category: 'feedback',
        tags: [],
        language,
        visibility: 'members',
        featureStatus: null,
        sourceType: 'faq',
        content: feedback.correction,
      },
      'From feedback',
    );
  }
}
