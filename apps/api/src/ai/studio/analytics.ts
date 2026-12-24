/**
 * Analytics from the usage and feedback records (MA-DEC-044). Nothing is estimated except
 * cost, and only when prices are configured. Playground and evaluation traffic is separate.
 */
import { Prisma } from '../../generated/prisma/client.js';
import type { ReleaseConfig } from './configuration.js';
import type { StudioDatabase } from './database.js';

export type Count = { key: string; count: number };

export type Analytics = {
  days: number;
  from: string;
  requests: {
    total: number;
    succeeded: number;
    failed: number;
    limited: number;
    blocked: number;
    cancelled: number;
  };
  latencyMs: { average: number | null; p95: number | null; firstTokenAverage: number | null };
  tokens: { input: number; output: number };
  estimatedCostUsd: number | null;
  sources: Count[];
  models: Array<{ key: string; count: number; inputTokens: number; outputTokens: number }>;
  languages: Count[];
  errors: Count[];
  tools: Count[];
  retrieval: { modelRequests: number; withKnowledge: number };
  approved: number;
  feedback: { byKind: Count[]; open: number };
  daily: Array<{ date: string; requests: number; failed: number }>;
  playground: { requests: number; inputTokens: number; outputTokens: number };
};

type Totals = {
  total: number;
  succeeded: number;
  failed: number;
  limited: number;
  blocked: number;
  cancelled: number;
  latency: number | null;
  p95: number | null;
  first_token: number | null;
  input: number;
  output: number;
  model_requests: number;
  with_knowledge: number;
  approved: number;
};

export async function analytics(
  db: StudioDatabase,
  days: number,
  pricing: ReleaseConfig['model']['pricing'],
  now = new Date(),
): Promise<Analytics> {
  const from = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)),
  );
  const range = Prisma.sql`created_at >= ${from} AND NOT playground`;
  return db.read(async (client) => {
    const group = (column: string) =>
      client.$queryRaw<Count[]>(Prisma.sql`
        SELECT ${Prisma.raw(column)} AS key, count(*)::int AS count
          FROM custom_ai.usage_record
         WHERE ${range} AND ${Prisma.raw(column)} IS NOT NULL
         GROUP BY 1 ORDER BY 2 DESC LIMIT 20`);
    const [totals] = await client.$queryRaw<Totals[]>`
      SELECT count(*)::int AS total,
             (count(*) FILTER (WHERE outcome = 'ok'))::int AS succeeded,
             (count(*) FILTER (WHERE outcome = 'error'))::int AS failed,
             (count(*) FILTER (WHERE outcome = 'limited'))::int AS limited,
             (count(*) FILTER (WHERE outcome = 'blocked'))::int AS blocked,
             (count(*) FILTER (WHERE outcome = 'cancelled'))::int AS cancelled,
             (avg(latency_ms) FILTER (WHERE outcome = 'ok'))::float8 AS latency,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
               FILTER (WHERE outcome = 'ok') AS p95,
             (avg(first_token_ms) FILTER (WHERE outcome = 'ok'))::float8 AS first_token,
             COALESCE(sum(input_tokens), 0)::float8 AS input,
             COALESCE(sum(output_tokens), 0)::float8 AS output,
             (count(*) FILTER (WHERE source = 'model' AND model IS NOT NULL))::int AS model_requests,
             (count(*) FILTER (WHERE source = 'model' AND retrieved > 0))::int AS with_knowledge,
             (count(*) FILTER (WHERE source = 'approved'))::int AS approved
        FROM custom_ai.usage_record
       WHERE ${range}`;
    const [sources, languages, errors, tools, models, daily, playground, kinds, open] =
      await Promise.all([
        group('source'),
        group('language'),
        group('error_code'),
        group('tool'),
        client.$queryRaw<Analytics['models']>`
          SELECT model AS key, count(*)::int AS count,
                 COALESCE(sum(input_tokens), 0)::float8 AS "inputTokens",
                 COALESCE(sum(output_tokens), 0)::float8 AS "outputTokens"
            FROM custom_ai.usage_record
           WHERE ${range} AND model IS NOT NULL
           GROUP BY model ORDER BY 2 DESC`,
        client.$queryRaw<Array<{ date: string; requests: number; failed: number }>>`
          SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
                 count(*)::int AS requests,
                 (count(*) FILTER (WHERE outcome IN ('error', 'blocked')))::int AS failed
            FROM custom_ai.usage_record
           WHERE ${range}
           GROUP BY 1 ORDER BY 1`,
        client.$queryRaw<Array<{ requests: number; input: number; output: number }>>`
          SELECT count(*)::int AS requests,
                 COALESCE(sum(input_tokens), 0)::float8 AS input,
                 COALESCE(sum(output_tokens), 0)::float8 AS output
            FROM custom_ai.usage_record
           WHERE created_at >= ${from} AND playground`,
        client.$queryRaw<Count[]>`
          SELECT kind AS key, count(*)::int AS count FROM custom_ai.feedback
           WHERE created_at >= ${from} GROUP BY kind ORDER BY 2 DESC`,
        client.aiFeedback.count({ where: { status: { in: ['new', 'reviewing'] } } }),
      ]);
    const t = totals!;
    return {
      days,
      from: from.toISOString(),
      requests: {
        total: t.total,
        succeeded: t.succeeded,
        failed: t.failed,
        limited: t.limited,
        blocked: t.blocked,
        cancelled: t.cancelled,
      },
      latencyMs: { average: t.latency, p95: t.p95, firstTokenAverage: t.first_token },
      tokens: { input: t.input, output: t.output },
      estimatedCostUsd: pricing
        ? (t.input * pricing.inputPerMillion + t.output * pricing.outputPerMillion) / 1_000_000
        : null,
      sources,
      models,
      languages,
      errors,
      tools,
      retrieval: { modelRequests: t.model_requests, withKnowledge: t.with_knowledge },
      approved: t.approved,
      feedback: { byKind: kinds, open },
      daily,
      playground: {
        requests: playground[0]?.requests ?? 0,
        inputTokens: playground[0]?.input ?? 0,
        outputTokens: playground[0]?.output ?? 0,
      },
    };
  });
}
