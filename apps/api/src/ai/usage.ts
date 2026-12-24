/**
 * One record per question for analytics (MA-DEC-044): outcome, timing, tokens and which parts
 * of the pipeline ran. Never the question or the answer, and the account only as a keyed hash.
 * Records are removed after 180 days, action records after 90.
 */
import { Logger } from '@nestjs/common';
import { b64, keyedHash, uuidv7 } from '../identity/crypto.js';
import type { StudioDatabase } from './studio/database.js';

export type UsageOutcome = 'ok' | 'error' | 'limited' | 'blocked' | 'cancelled';
export type UsageSource = 'model' | 'approved' | 'playground' | 'evaluation';

export type UsageEntry = {
  accountId: string;
  outcome: UsageOutcome;
  errorCode?: string | undefined;
  source: UsageSource;
  model?: string | undefined;
  release?: number | undefined;
  language: string;
  latencyMs: number;
  firstTokenMs?: number | undefined;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  retrieved?: number | undefined;
  answerId?: string | undefined;
  tool?: string | undefined;
};

const usageDays = 180;
const actionDays = 90;
const day = 24 * 60 * 60 * 1000;

export class UsageRecorder {
  private readonly log = new Logger('AiUsage');
  private purgedAt = 0;

  constructor(
    private readonly db: StudioDatabase,
    private readonly pepper: Buffer,
  ) {}

  userRef(accountId: string): string {
    return b64(keyedHash(this.pepper, 'ai-usage', accountId)).slice(0, 64);
  }

  /** Never fails the request it describes. */
  async record(entry: UsageEntry): Promise<void> {
    const playground = entry.source === 'playground' || entry.source === 'evaluation';
    try {
      await this.db.read((client) =>
        client.aiUsage.create({
          data: {
            id: uuidv7(),
            userRef: this.userRef(entry.accountId),
            outcome: entry.outcome,
            errorCode: entry.errorCode?.slice(0, 48) ?? null,
            source: entry.source,
            provider: entry.model ? 'gemini' : null,
            model: entry.model ?? null,
            release: entry.release ?? null,
            language: entry.language,
            latencyMs: Math.max(0, Math.round(entry.latencyMs)),
            firstTokenMs:
              entry.firstTokenMs === undefined ? null : Math.max(0, Math.round(entry.firstTokenMs)),
            inputTokens: entry.inputTokens ?? null,
            outputTokens: entry.outputTokens ?? null,
            retrieved: entry.retrieved ?? 0,
            answerId: entry.answerId ?? null,
            tool: entry.tool ?? null,
            playground,
          },
        }),
      );
      await this.purge();
    } catch {
      this.log.warn('Usage could not be recorded');
    }
  }

  /** At most once a day per process. */
  private async purge(): Promise<void> {
    if (Date.now() - this.purgedAt < day) return;
    this.purgedAt = Date.now();
    await this.db.read(async (client) => {
      await client.aiUsage.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - usageDays * day) } },
      });
      await client.aiToolAction.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - actionDays * day) } },
      });
    });
  }
}
