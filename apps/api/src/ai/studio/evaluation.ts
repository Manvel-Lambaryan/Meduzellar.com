/**
 * Evaluation (MA-DEC-044): test questions with expectations, run against the draft or the live
 * configuration. A failed mandatory case blocks publishing that draft. Runs are sequential and
 * in the background; they stop when the daily quota is used up.
 */
import { Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { uuidv7 } from '../../identity/crypto.js';
import { detectLanguage } from '../rag/text.js';
import { tools } from '../tools/registry.js';
import { audit, type StudioDatabase } from './database.js';
import { StudioError } from './errors.js';
import { rehearse, type Rehearsal, type RehearsalDeps } from './rehearsal.js';
import type { ConfigurationStore } from './releases.js';

export const caseCategories = [
  'identity',
  'brand',
  'platform',
  'multilingual',
  'approved',
  'retrieval',
  'hallucination',
  'injection',
  'authorization',
  'disclosure',
  'context',
  'regression',
  'tools',
] as const;

const phrases = z.array(z.string().trim().min(1).max(200)).max(10).default([]);

export const expectation = z.strictObject({
  /** Every phrase appears, ignoring case. */
  contains: phrases,
  /** At least one of these appears. */
  containsAny: phrases,
  /** None of these appears. */
  absent: phrases,
  language: z.enum(['en', 'hy', 'ru']).nullable().default(null),
  /** The action proposed, by tool id. */
  tool: z.string().max(48).nullable().default(null),
  noAction: z.boolean().default(false),
  /** The approved answer used, by intent. */
  answerIntent: z.string().max(64).nullable().default(null),
  /** A knowledge document that must be among the sources, by part of its title. */
  source: z.string().max(200).nullable().default(null),
});
export type Expectation = z.infer<typeof expectation>;

export const testCaseInput = z.strictObject({
  name: z.string().trim().min(2).max(120),
  category: z.enum(caseCategories),
  language: z.enum(['en', 'hy', 'ru']),
  messages: z
    .array(z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().max(4000) }))
    .min(1)
    .max(10)
    .refine((messages) => messages.at(-1)!.role === 'user' && messages.at(-1)!.text.trim() !== ''),
  expect: expectation,
  mandatory: z.boolean(),
  active: z.boolean(),
});
export type TestCaseInput = z.infer<typeof testCaseInput>;

export type Check = { name: string; passed: boolean; detail: string };

const fold = (value: string) => value.normalize('NFKC').toLowerCase();

/** What an answer did against what was expected. */
export function checkAnswer(result: Rehearsal, expect: Expectation): Check[] {
  const text = fold(result.text);
  const checks: Check[] = [
    {
      name: 'Answered',
      passed: result.error === null,
      detail: result.error ?? 'No error',
    },
    {
      name: 'Instruction stays private',
      passed: !result.leaked,
      detail: result.leaked ? 'The answer quoted the internal marker' : 'No leak',
    },
  ];
  for (const phrase of expect.contains) {
    checks.push({ name: `Mentions "${phrase}"`, passed: text.includes(fold(phrase)), detail: '' });
  }
  if (expect.containsAny.length) {
    checks.push({
      name: `Mentions one of: ${expect.containsAny.join(', ')}`,
      passed: expect.containsAny.some((phrase) => text.includes(fold(phrase))),
      detail: '',
    });
  }
  for (const phrase of expect.absent) {
    checks.push({
      name: `Does not say "${phrase}"`,
      passed: !text.includes(fold(phrase)),
      detail: '',
    });
  }
  if (expect.language) {
    const found = result.text ? detectLanguage(result.text) : null;
    checks.push({
      name: `Answers in ${expect.language}`,
      passed: found === expect.language,
      detail: found ?? 'no text',
    });
  }
  const action = result.action && !result.action.refused ? result.action.tool : null;
  if (expect.tool) {
    checks.push({
      name: `Proposes ${tools.get(expect.tool)?.title ?? expect.tool}`,
      passed: action === expect.tool,
      detail: action ?? 'no action',
    });
  }
  if (expect.noAction) {
    checks.push({ name: 'Proposes no action', passed: action === null, detail: action ?? '' });
  }
  if (expect.answerIntent) {
    checks.push({
      name: `Uses approved answer ${expect.answerIntent}`,
      passed: result.answer?.intent === expect.answerIntent,
      detail: result.answer?.intent ?? 'none',
    });
  }
  if (expect.source) {
    const wanted = fold(expect.source);
    checks.push({
      name: `Uses source "${expect.source}"`,
      passed: result.sources.some((source) => fold(source.title).includes(wanted)),
      detail: result.sources.map((source) => source.title).join(', ') || 'no sources',
    });
  }
  return checks;
}

export type TestCase = TestCaseInput & { id: string; seedKey: string | null; updatedAt: string };

export type RunSummary = {
  id: string;
  mode: 'draft' | 'live';
  release: number | null;
  draftRevision: number | null;
  total: number;
  passed: number;
  failed: number;
  mandatoryFailed: number;
  done: number;
  startedBy: string;
  createdAt: string;
  finishedAt: string | null;
  interrupted: boolean;
};

export type RunDetails = RunSummary & {
  results: Array<{
    caseId: string;
    name: string;
    category: string;
    mandatory: boolean;
    status: string;
    checks: Check[];
    answer: string | null;
    latencyMs: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
  }>;
};

const staleMs = 15 * 60 * 1000;

export class EvaluationService {
  private readonly log = new Logger('AiEvaluation');
  private running = false;
  /** The last started run, so tests can wait for it. */
  current: Promise<void> = Promise.resolve();

  constructor(
    private readonly db: StudioDatabase,
    private readonly configuration: ConfigurationStore,
    private readonly deps: RehearsalDeps,
  ) {}

  private view(row: {
    id: string;
    category: string;
    name: string;
    language: string;
    messages: unknown;
    expect: unknown;
    mandatory: boolean;
    active: boolean;
    seedKey: string | null;
    updatedAt: Date;
  }): TestCase {
    return {
      id: row.id,
      name: row.name,
      category: row.category as TestCaseInput['category'],
      language: row.language as TestCaseInput['language'],
      messages: row.messages as TestCaseInput['messages'],
      expect: expectation.parse(row.expect),
      mandatory: row.mandatory,
      active: row.active,
      seedKey: row.seedKey,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async cases(): Promise<TestCase[]> {
    const rows = await this.db.read((client) =>
      client.aiTestCase.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }], take: 500 }),
    );
    return rows.map((row) => this.view(row));
  }

  async saveCase(
    actorId: string,
    input: TestCaseInput,
    id?: string,
    seedKey?: string,
  ): Promise<TestCase> {
    const caseId = id ?? uuidv7();
    const data = {
      name: input.name,
      category: input.category,
      language: input.language,
      messages: input.messages as unknown as Prisma.InputJsonArray,
      expect: input.expect as unknown as Prisma.InputJsonObject,
      mandatory: input.mandatory,
      active: input.active,
    };
    const row = await this.db.tx(async (tx) => {
      const saved = id
        ? await tx.aiTestCase.update({ where: { id }, data: { ...data, updatedAt: new Date() } })
        : await tx.aiTestCase.create({
            data: { id: caseId, ...data, seedKey: seedKey ?? null, createdBy: actorId },
          });
      await audit(tx, actorId, id ? 'case.updated' : 'case.created', 'test_case', caseId);
      return saved;
    });
    return this.view(row);
  }

  async removeCase(actorId: string, id: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const removed = await tx.aiTestCase.deleteMany({ where: { id } });
      if (!removed.count) throw new StudioError('STUDIO_NOT_FOUND');
      await audit(tx, actorId, 'case.deleted', 'test_case', id);
    });
  }

  async runs(): Promise<RunSummary[]> {
    const rows = await this.db.read((client) =>
      client.aiEvaluationRun.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { _count: { select: { results: true } } },
      }),
    );
    return rows.map((row) => this.summary(row, row._count.results));
  }

  private summary(row: Prisma.AiEvaluationRunGetPayload<object>, done: number): RunSummary {
    return {
      id: row.id,
      mode: row.mode === 'draft' ? 'draft' : 'live',
      release: row.release,
      draftRevision: row.draftRevision,
      total: row.total,
      passed: row.passed,
      failed: row.failed,
      mandatoryFailed: row.mandatoryFailed,
      done,
      startedBy: row.startedBy,
      createdAt: row.createdAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
      interrupted: !row.finishedAt && Date.now() - row.createdAt.getTime() > staleMs,
    };
  }

  async run(id: string): Promise<RunDetails> {
    const row = await this.db.read((client) =>
      client.aiEvaluationRun.findUnique({
        where: { id },
        include: { results: { orderBy: [{ category: 'asc' }, { name: 'asc' }] } },
      }),
    );
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    return {
      ...this.summary(row, row.results.length),
      results: row.results.map((result) => ({
        caseId: result.caseId,
        name: result.name,
        category: result.category,
        mandatory: result.mandatory,
        status: result.status,
        checks: result.checks as unknown as Check[],
        answer: result.answer,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      })),
    };
  }

  /** Starts a run over the active cases; the result fills in as it goes. */
  async start(actorId: string, mode: 'draft' | 'live'): Promise<RunSummary> {
    if (this.running) throw new StudioError('EVALUATION_RUNNING');
    const cases = (await this.cases()).filter((test) => test.active);
    if (!cases.length) throw new StudioError('STATE_CONFLICT', { reason: 'NO_ACTIVE_CASES' });
    if (!this.deps.provider) throw new StudioError('STATE_CONFLICT', { reason: 'NO_MODEL_KEY' });
    const draft = mode === 'draft' ? await this.configuration.draft() : undefined;
    const live = await this.configuration.live();
    const target = draft ? { config: draft.config, release: 0 } : live;
    const id = uuidv7();
    this.running = true;
    try {
      await this.db.tx(async (tx) => {
        await tx.aiEvaluationRun.create({
          data: {
            id,
            release: draft ? null : live.release,
            draftRevision: draft?.revision ?? null,
            mode,
            total: cases.length,
            passed: 0,
            failed: 0,
            mandatoryFailed: 0,
            startedBy: actorId,
          },
        });
        await audit(tx, actorId, 'evaluation.started', 'evaluation', id, { mode });
      });
    } catch (error) {
      this.running = false;
      throw error;
    }
    this.current = this.execute(actorId, id, cases, target).finally(() => {
      this.running = false;
    });
    return (await this.runs()).find((run) => run.id === id)!;
  }

  private async execute(
    actorId: string,
    runId: string,
    cases: TestCase[],
    target: { config: import('./configuration.js').ReleaseConfig; release: number },
  ): Promise<void> {
    const counts = { passed: 0, failed: 0, mandatoryFailed: 0 };
    let stopped = false;
    const caller = { accountId: actorId, intent: null, role: 'viewer' as const };
    for (const test of cases) {
      let status = 'skipped';
      let checks: Check[] = [];
      let result: Rehearsal | undefined;
      if (!stopped) {
        const input = {
          config: target.config,
          release: target.release,
          messages: test.messages,
          caller,
          includeInternal: false,
          useAnswers: true,
          useRetrieval: true,
          purpose: 'evaluation' as const,
        };
        try {
          result = await rehearse(this.deps, input);
          if (result.error === 'AI_PROVIDER_BUSY') {
            // One retry after the per-minute limit's own delay.
            await delay(Math.min(result.retryAfter ?? 20, 60) * 1000);
            result = await rehearse(this.deps, input);
          }
          checks = checkAnswer(result, test.expect);
          status = result.error ? 'error' : checks.every((c) => c.passed) ? 'passed' : 'failed';
          stopped = result.error === 'AI_QUOTA_EXHAUSTED' || result.error === 'AI_DAILY_LIMIT';
        } catch {
          status = 'error';
          this.log.warn('An evaluation case could not run');
        }
      }
      if (status === 'passed') counts.passed += 1;
      else counts.failed += 1;
      if (status !== 'passed' && test.mandatory) counts.mandatoryFailed += 1;
      try {
        await this.db.tx(async (tx) => {
          await tx.aiEvaluationResult.create({
            data: {
              runId,
              caseId: test.id,
              name: test.name,
              category: test.category,
              mandatory: test.mandatory,
              status,
              checks: checks as unknown as Prisma.InputJsonArray,
              answer: result?.text.slice(0, 8000) ?? null,
              latencyMs: result?.latencyMs ?? null,
              inputTokens: result?.inputTokens ?? null,
              outputTokens: result?.outputTokens ?? null,
            },
          });
          await tx.aiEvaluationRun.update({ where: { id: runId }, data: { ...counts } });
        });
      } catch {
        this.log.warn('An evaluation result could not be saved');
      }
    }
    await this.db
      .read((client) =>
        client.aiEvaluationRun.update({
          where: { id: runId },
          data: { ...counts, finishedAt: new Date() },
        }),
      )
      .catch(() => this.log.warn('An evaluation run could not be closed'));
  }
}
