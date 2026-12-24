/**
 * The configuration's draft and releases (MA-DEC-044). Releases are numbered and never change;
 * the highest number is live, so publishing or rolling back is one insert and applies at once.
 */
import { Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { OwnerDatabaseError } from '../../owner-database.service.js';
import { checkConfiguration, diffConfigurations, type Change, type Finding } from './checks.js';
import { readStoredConfig, type ReleaseConfig } from './configuration.js';
import { audit, type StudioDatabase, type Tx } from './database.js';
import { StudioError } from './errors.js';

export type Live = { release: number; config: ReleaseConfig };
export type Draft = {
  config: ReleaseConfig;
  revision: number;
  status: 'editing' | 'review';
  updatedBy: string | null;
  updatedAt: string;
};
export type ReleaseSummary = {
  number: number;
  note: string;
  restoredFrom: number | null;
  createdBy: string;
  createdAt: string;
};

const cacheMs = 3000;
const json = (config: ReleaseConfig) => config as unknown as Prisma.InputJsonObject;

export class ConfigurationStore {
  private readonly log = new Logger('AiStudio');
  private cached: { at: number; value: Live } | undefined;

  constructor(
    private readonly db: StudioDatabase,
    readonly defaults: ReleaseConfig,
  ) {}

  /** Stored settings, completed from the defaults. */
  private parse(stored: unknown): ReleaseConfig | undefined {
    return readStoredConfig(stored, this.defaults);
  }

  /** What the assistant uses now; release 0 is the built-in default. */
  async live(): Promise<Live> {
    if (this.cached && Date.now() - this.cached.at < cacheMs) return this.cached.value;
    let rows;
    try {
      rows = await this.db.read((client) =>
        client.aiRelease.findMany({ orderBy: { number: 'desc' }, take: 5 }),
      );
    } catch (error) {
      // Keep answering with the last configuration read while the database is away.
      if (this.cached) return this.cached.value;
      throw error;
    }
    let value: Live = { release: 0, config: this.defaults };
    for (const row of rows) {
      const config = this.parse(row.config);
      if (config) {
        value = { release: row.number, config };
        break;
      }
      this.log.error(`Release ${row.number} has an invalid configuration and is skipped`);
    }
    this.cached = { at: Date.now(), value };
    return value;
  }

  forget(): void {
    // Read again next time; the last value still serves as a fallback.
    if (this.cached) this.cached.at = 0;
  }

  async releases(): Promise<ReleaseSummary[]> {
    const rows = await this.db.read((client) =>
      client.aiRelease.findMany({
        orderBy: { number: 'desc' },
        take: 100,
        select: { number: true, note: true, restoredFrom: true, createdBy: true, createdAt: true },
      }),
    );
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  async release(number: number): Promise<ReleaseConfig> {
    if (number === 0) return this.defaults;
    const row = await this.db.read((client) => client.aiRelease.findUnique({ where: { number } }));
    const config = row && this.parse(row.config);
    if (!config) throw new StudioError('STUDIO_NOT_FOUND');
    return config;
  }

  private async row(tx: Tx) {
    return tx.aiDraft.findUnique({ where: { id: 1 } });
  }

  /** The working copy; it starts as a copy of the live configuration. */
  async draft(): Promise<Draft> {
    let row = await this.db.read((client) => this.row(client));
    if (!row) {
      const { config } = await this.live();
      row = await this.db.read((client) =>
        client.aiDraft.upsert({
          where: { id: 1 },
          create: { id: 1, config: json(config) },
          update: {},
        }),
      );
    }
    const config = this.parse(row.config);
    return {
      config: config ?? (await this.live()).config,
      revision: row.revision,
      status: row.status === 'review' ? 'review' : 'editing',
      updatedBy: row.updatedBy,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async change(
    tx: Tx,
    revision: number,
    data: { config?: Prisma.InputJsonObject; status?: string; updatedBy: string },
  ): Promise<void> {
    const changed = await tx.aiDraft.updateMany({
      where: { id: 1, revision },
      data: { ...data, revision: revision + 1, updatedAt: new Date() },
    });
    if (!changed.count) throw new StudioError('REVISION_CONFLICT');
  }

  async saveDraft(actorId: string, revision: number, config: ReleaseConfig): Promise<Draft> {
    await this.draft();
    await this.db.tx(async (tx) => {
      await this.change(tx, revision, {
        config: json(config),
        status: 'editing',
        updatedBy: actorId,
      });
      await audit(tx, actorId, 'draft.saved', 'configuration', 'draft', {
        revision: revision + 1,
      });
    });
    return this.draft();
  }

  async submitDraft(actorId: string, revision: number): Promise<Draft> {
    await this.draft();
    await this.db.tx(async (tx) => {
      await this.change(tx, revision, { status: 'review', updatedBy: actorId });
      await audit(tx, actorId, 'draft.submitted', 'configuration', 'draft', {
        revision: revision + 1,
      });
    });
    return this.draft();
  }

  /** Throws the working changes away: the draft becomes the live configuration again. */
  async discardDraft(actorId: string, revision: number): Promise<Draft> {
    const { config } = await this.live();
    await this.draft();
    await this.db.tx(async (tx) => {
      await this.change(tx, revision, {
        config: json(config),
        status: 'editing',
        updatedBy: actorId,
      });
      await audit(tx, actorId, 'draft.discarded', 'configuration', 'draft');
    });
    return this.draft();
  }

  /**
   * Findings that block publication, including mandatory failures of the latest evaluation of
   * exactly this draft.
   */
  async findings(config: ReleaseConfig, draftRevision: number): Promise<Finding[]> {
    const findings = checkConfiguration(config);
    const run = await this.db.read((client) =>
      client.aiEvaluationRun.findFirst({
        where: { draftRevision, finishedAt: { not: null } },
        orderBy: { createdAt: 'desc' },
        select: { mandatoryFailed: true },
      }),
    );
    if (run && run.mandatoryFailed > 0) {
      findings.push({
        code: 'MANDATORY_EVALUATION_FAILED',
        severity: 'error',
        path: 'evaluation',
        message: `${run.mandatoryFailed} mandatory evaluation case(s) failed for this draft.`,
      });
    }
    return findings;
  }

  private async insert(
    tx: Tx,
    actorId: string,
    config: ReleaseConfig,
    note: string,
    restoredFrom: number | null,
  ): Promise<number> {
    const latest = await tx.aiRelease.findFirst({
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    const number = (latest?.number ?? 0) + 1;
    await tx.aiRelease.create({
      data: { number, config: json(config), note, restoredFrom, createdBy: actorId },
    });
    return number;
  }

  async publish(actorId: string, revision: number, note: string): Promise<Live> {
    const draft = await this.draft();
    if (draft.revision !== revision) throw new StudioError('REVISION_CONFLICT');
    const findings = await this.findings(draft.config, revision);
    if (findings.some((finding) => finding.severity === 'error')) {
      throw new StudioError('CHECKS_FAILED', { findings });
    }
    const live = await this.live();
    if (live.release > 0 && !diffConfigurations(live.config, draft.config).length) {
      throw new StudioError('STATE_CONFLICT', { reason: 'NOTHING_TO_PUBLISH' });
    }
    const number = await this.publishing(() =>
      this.db.tx(async (tx) => {
        await this.change(tx, revision, { status: 'editing', updatedBy: actorId });
        const number = await this.insert(tx, actorId, draft.config, note, null);
        await audit(tx, actorId, 'configuration.published', 'release', number);
        return number;
      }),
    );
    return { release: number, config: draft.config };
  }

  async rollback(actorId: string, source: number, note: string): Promise<Live> {
    const config = await this.release(source);
    const findings = checkConfiguration(config);
    if (findings.some((finding) => finding.severity === 'error')) {
      throw new StudioError('CHECKS_FAILED', { findings });
    }
    const live = await this.live();
    const draft = await this.draft();
    const untouched = !diffConfigurations(live.config, draft.config).length;
    const number = await this.publishing(() =>
      this.db.tx(async (tx) => {
        const number = await this.insert(tx, actorId, config, note, source);
        // A draft with no changes of its own follows the restored configuration.
        if (untouched) {
          await this.change(tx, draft.revision, {
            config: json(config),
            status: 'editing',
            updatedBy: actorId,
          });
        }
        await audit(tx, actorId, 'configuration.rolled_back', 'release', number, {
          restoredFrom: source,
        });
        return number;
      }),
    );
    return { release: number, config };
  }

  /** Two publications at the same moment: the second gets a conflict, never a mix. */
  private async publishing<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT') {
        throw new StudioError('REVISION_CONFLICT');
      }
      throw error;
    } finally {
      this.forget();
    }
  }

  async changes(from: number | 'draft', to: number | 'draft'): Promise<Change[]> {
    const read = async (at: number | 'draft') =>
      at === 'draft' ? (await this.draft()).config : this.release(at);
    return diffConfigurations(await read(from), await read(to));
  }
}
