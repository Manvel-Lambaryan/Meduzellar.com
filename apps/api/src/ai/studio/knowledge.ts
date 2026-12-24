/**
 * The knowledge base (MA-DEC-044). Every save is a new immutable version; only a published
 * version is searchable, and publishing replaces its passages in one transaction, so the
 * assistant never sees half of an update. Uploaded files are data: nothing in them runs.
 */
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { uuidv7 } from '../../identity/crypto.js';
import { AiError } from '../errors.js';
import type { EmbeddingProvider } from '../provider.js';
import { chunkDocument } from '../rag/chunk.js';
import { extractText, mimeOf, type FileKind } from '../rag/extract.js';
import { pipelineVersion, prepareChunks, writeChunks } from '../rag/indexer.js';
import { cleanText, sha256Hex } from '../rag/text.js';
import { audit, type StudioDatabase, type Tx } from './database.js';
import { StudioError } from './errors.js';
import type { ConfigurationStore } from './releases.js';

export const sourceTypes = [
  'article',
  'faq',
  'product',
  'feature',
  'company',
  'support',
  'policy',
  'upload',
] as const;
export const featureStatuses = [
  'available',
  'beta',
  'development',
  'planned',
  'unavailable',
] as const;

const line = (max: number) => z.string().trim().max(max);

export const documentFields = z.strictObject({
  title: line(200).pipe(z.string().min(2)),
  category: line(40).pipe(z.string().min(1)),
  tags: z.array(line(30).pipe(z.string().min(1))).max(10),
  language: z.enum(['en', 'hy', 'ru', 'mixed']),
  visibility: z.enum(['members', 'internal']),
  featureStatus: z.enum(featureStatuses).nullable(),
  sourceType: z.enum(sourceTypes),
});
export type DocumentFields = z.infer<typeof documentFields>;

export const documentInput = documentFields.extend({
  content: z
    .string()
    .max(300_000)
    .transform((value) => cleanText(value))
    .pipe(z.string().min(1)),
});
export type DocumentInput = z.infer<typeof documentInput>;

type Source = { fileName: string; fileMime: string; data: Buffer };

export type DocumentSummary = DocumentFields & {
  id: string;
  status: string;
  latestVersion: number;
  publishedVersion: number | null;
  indexState: string;
  indexError: string | null;
  indexedAt: string | null;
  passages: number;
  /** Indexed with an older pipeline or another embedding model: reindex it. */
  stale: boolean;
  updatedAt: string;
};

export type VersionSummary = {
  version: number;
  note: string;
  fileName: string | null;
  fileSize: number | null;
  createdBy: string;
  createdAt: string;
  publishedAt: string | null;
};

export type DocumentDetails = DocumentSummary & {
  content: string;
  versions: VersionSummary[];
};

export type Filters = {
  status?: string | undefined;
  category?: string | undefined;
  language?: string | undefined;
  visibility?: string | undefined;
  q?: string | undefined;
};

type Row = Prisma.AiDocumentGetPayload<object>;

export class KnowledgeService {
  private readonly log = new Logger('AiKnowledge');

  constructor(
    private readonly db: StudioDatabase,
    private readonly configuration: ConfigurationStore,
    private readonly embeddings: EmbeddingProvider | undefined,
    /** Counts embedding requests against the day's allowance. */
    private readonly spendEmbeddings: (texts: number) => Promise<void>,
  ) {}

  async list(filters: Filters = {}): Promise<DocumentSummary[]> {
    const where: Prisma.AiDocumentWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.language ? { language: filters.language } : {}),
      ...(filters.visibility ? { visibility: filters.visibility } : {}),
      ...(filters.q
        ? {
            OR: [
              { title: { contains: filters.q, mode: 'insensitive' } },
              { tags: { has: filters.q.toLowerCase() } },
            ],
          }
        : {}),
    };
    const [rows, passages] = await this.db.read((client) =>
      Promise.all([
        client.aiDocument.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 500 }),
        client.$queryRaw<Array<{ document_id: string; total: number; current: number }>>`
          SELECT c.document_id, count(*)::int AS total,
                 (count(*) FILTER (WHERE c.pipeline = ${pipelineVersion}
                   AND c.embedding_model IS NOT DISTINCT FROM ${this.embeddings?.model ?? null}))::int
                   AS current
            FROM custom_ai.chunk c
           GROUP BY c.document_id`,
      ]),
    );
    const counts = new Map(passages.map((entry) => [entry.document_id, entry]));
    return rows.map((row) => this.summary(row, counts.get(row.id)));
  }

  private summary(row: Row, chunks?: { total: number; current: number }): DocumentSummary {
    return {
      id: row.id,
      title: row.title,
      category: row.category,
      tags: row.tags,
      language: row.language as DocumentFields['language'],
      visibility: row.visibility as DocumentFields['visibility'],
      featureStatus: row.featureStatus as DocumentFields['featureStatus'],
      sourceType: row.sourceType as DocumentFields['sourceType'],
      status: row.status,
      latestVersion: row.latestVersion,
      publishedVersion: row.publishedVersion,
      indexState: row.indexState,
      indexError: row.indexError,
      indexedAt: row.indexedAt?.toISOString() ?? null,
      passages: chunks?.total ?? 0,
      stale: chunks !== undefined && chunks.current < chunks.total,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async get(id: string): Promise<DocumentDetails> {
    const found = await this.db.read(async (client) => {
      const row = await client.aiDocument.findUnique({ where: { id } });
      if (!row) return undefined;
      const [versions, latest, passages] = await Promise.all([
        client.aiDocumentVersion.findMany({
          where: { documentId: id },
          orderBy: { version: 'desc' },
          take: 50,
          select: {
            version: true,
            note: true,
            fileName: true,
            fileSize: true,
            createdBy: true,
            createdAt: true,
            publishedAt: true,
          },
        }),
        client.aiDocumentVersion.findUniqueOrThrow({
          where: { documentId_version: { documentId: id, version: row.latestVersion } },
          select: { data: true },
        }),
        client.$queryRaw<Array<{ total: number; current: number }>>`
          SELECT count(*)::int AS total,
                 (count(*) FILTER (WHERE pipeline = ${pipelineVersion}
                   AND embedding_model IS NOT DISTINCT FROM ${this.embeddings?.model ?? null}))::int
                   AS current
            FROM custom_ai.chunk WHERE document_id = ${id}::uuid`,
      ]);
      return { row, versions, latest, passages: passages[0] };
    });
    if (!found) throw new StudioError('STUDIO_NOT_FOUND');
    return {
      ...this.summary(found.row, found.passages),
      content: (found.latest.data as { content: string }).content,
      versions: found.versions.map((version) => ({
        ...version,
        createdAt: version.createdAt.toISOString(),
        publishedAt: version.publishedAt?.toISOString() ?? null,
      })),
    };
  }

  /** The same text, or the same file, is not stored twice. */
  private async refuseDuplicate(
    contentHash: string,
    fileHash: string | undefined,
    except?: string,
  ): Promise<void> {
    const duplicate = await this.db.read(async (client) => {
      const byContent = await client.aiDocument.findFirst({
        where: {
          contentHash,
          status: { not: 'archived' },
          ...(except ? { id: { not: except } } : {}),
        },
        select: { id: true, title: true },
      });
      if (byContent || !fileHash) return byContent;
      const version = await client.aiDocumentVersion.findFirst({
        where: {
          fileHash,
          document: { status: { not: 'archived' } },
          ...(except ? { documentId: { not: except } } : {}),
        },
        select: { document: { select: { id: true, title: true } } },
      });
      return version?.document ?? null;
    });
    if (duplicate) {
      throw new StudioError('DUPLICATE_CONTENT', { id: duplicate.id, title: duplicate.title });
    }
  }

  private versionRow(
    documentId: string,
    version: number,
    actorId: string,
    input: DocumentInput,
    note: string,
    source?: Source,
  ) {
    return {
      documentId,
      version,
      data: input as unknown as Prisma.InputJsonObject,
      contentHash: sha256Hex(input.content),
      note,
      createdBy: actorId,
      ...(source
        ? {
            fileName: source.fileName,
            fileMime: source.fileMime,
            fileSize: source.data.length,
            fileHash: sha256Hex(source.data),
            fileData: new Uint8Array(source.data),
          }
        : {}),
    };
  }

  private denormalized(input: DocumentInput) {
    const { title, category, tags, language, visibility, featureStatus, sourceType } = input;
    return {
      title,
      category,
      tags: tags.map((tag) => tag.toLowerCase()),
      language,
      visibility,
      featureStatus,
      sourceType,
      contentHash: sha256Hex(input.content),
    };
  }

  async create(
    actorId: string,
    input: DocumentInput,
    note = 'Created',
    extra: { source?: Source; seedKey?: string } = {},
  ): Promise<DocumentDetails> {
    await this.refuseDuplicate(
      sha256Hex(input.content),
      extra.source && sha256Hex(extra.source.data),
    );
    const id = uuidv7();
    await this.db.tx(async (tx) => {
      await tx.aiDocument.create({
        data: {
          id,
          status: 'draft',
          latestVersion: 1,
          ...this.denormalized(input),
          seedKey: extra.seedKey ?? null,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
      await tx.aiDocumentVersion.create({
        data: this.versionRow(id, 1, actorId, input, note, extra.source),
      });
      await audit(tx, actorId, 'document.created', 'document', id);
    });
    return this.get(id);
  }

  /** A new document from an uploaded file; its text is extracted on the server. */
  async upload(
    actorId: string,
    fileName: string,
    data: Buffer,
    fields: DocumentFields,
  ): Promise<DocumentDetails> {
    const { kind, text } = await extractText(fileName, data);
    const input = documentInput.parse({ ...fields, sourceType: 'upload', content: text });
    return this.create(actorId, input, 'Uploaded', {
      source: { fileName: fileName.slice(0, 200), fileMime: mimeOf[kind], data },
    });
  }

  private async lock(tx: Tx, id: string): Promise<Row> {
    await tx.$queryRaw`SELECT id FROM custom_ai.document WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await tx.aiDocument.findUnique({ where: { id } });
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    return row;
  }

  /** Saves a new version; `revision` is the version the editor started from. */
  async update(
    actorId: string,
    id: string,
    revision: number,
    input: DocumentInput,
    note: string,
    source?: Source,
  ): Promise<DocumentDetails> {
    await this.refuseDuplicate(sha256Hex(input.content), source && sha256Hex(source.data), id);
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.latestVersion !== revision) throw new StudioError('REVISION_CONFLICT');
      if (row.status === 'archived')
        throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVED' });
      const version = revision + 1;
      await tx.aiDocumentVersion.create({
        data: this.versionRow(id, version, actorId, input, note, source),
      });
      await tx.aiDocument.update({
        where: { id },
        data: {
          ...this.denormalized(input),
          status: 'draft',
          latestVersion: version,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      await audit(tx, actorId, 'document.updated', 'document', id, { version });
    });
    return this.get(id);
  }

  /** Extracts the original file of the latest upload again, as a new draft version. */
  async reprocess(actorId: string, id: string): Promise<DocumentDetails> {
    const found = await this.db.read(async (client) => {
      const row = await client.aiDocument.findUnique({ where: { id } });
      const version = await client.aiDocumentVersion.findFirst({
        where: { documentId: id, fileData: { not: null } },
        orderBy: { version: 'desc' },
        select: { fileName: true, fileData: true, data: true },
      });
      return row && version ? { row, version } : undefined;
    });
    if (!found) throw new StudioError('STUDIO_NOT_FOUND', { reason: 'NO_FILE' });
    const data = Buffer.from(found.version.fileData!);
    const { kind, text } = await extractText(found.version.fileName!, data);
    const previous = found.version.data as unknown as DocumentInput;
    const input = documentInput.parse({ ...previous, content: text });
    return this.update(actorId, id, found.row.latestVersion, input, 'Reprocessed', {
      fileName: found.version.fileName!,
      fileMime: mimeOf[kind as FileKind],
      data,
    });
  }

  async submit(actorId: string, id: string): Promise<DocumentDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'draft') throw new StudioError('STATE_CONFLICT');
      await tx.aiDocument.update({
        where: { id },
        data: { status: 'review', updatedBy: actorId, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'document.submitted', 'document', id);
    });
    return this.get(id);
  }

  /**
   * Passages (and vectors) for one version, computed before anything changes. Without an
   * embedding service they are stored for keyword search and marked so.
   */
  private async passages(data: DocumentInput) {
    const { retrieval } = (await this.configuration.live()).config;
    try {
      if (!this.embeddings) {
        const chunks = await prepareChunks(data.title, data.content, retrieval, undefined);
        return { chunks, model: undefined };
      }
      await this.spendEmbeddings(chunkDocument(data.title, data.content, retrieval).length);
      return {
        chunks: await prepareChunks(data.title, data.content, retrieval, this.embeddings),
        model: this.embeddings.model,
      };
    } catch (error) {
      if (error instanceof StudioError) throw error;
      const code = error instanceof AiError ? error.code : 'AI_UNAVAILABLE';
      this.log.warn(`Indexing failed: ${code}`);
      throw new StudioError('INDEXING_FAILED', { reason: code });
    }
  }

  private async index(
    actorId: string,
    id: string,
    version: number,
    action: 'document.published' | 'document.reindexed',
  ): Promise<void> {
    const found = await this.db.read((client) =>
      client.aiDocumentVersion.findUnique({
        where: { documentId_version: { documentId: id, version } },
        select: { data: true },
      }),
    );
    if (!found) throw new StudioError('STUDIO_NOT_FOUND');
    const data = found.data as unknown as DocumentInput;
    let prepared;
    try {
      prepared = await this.passages(data);
    } catch (error) {
      await this.db.read((client) =>
        client.aiDocument.updateMany({
          where: { id },
          data: {
            indexError: String((error as StudioError).detail?.reason ?? 'FAILED').slice(0, 48),
          },
        }),
      );
      throw error;
    }
    const { chunks, model } = prepared;
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (action === 'document.published' && row.latestVersion !== version) {
        throw new StudioError('REVISION_CONFLICT');
      }
      if (action === 'document.reindexed' && row.publishedVersion !== version) {
        throw new StudioError('REVISION_CONFLICT');
      }
      await tx.aiChunk.deleteMany({ where: { documentId: id } });
      await writeChunks(tx, id, version, chunks, model);
      await tx.aiDocument.update({
        where: { id },
        data: {
          ...(action === 'document.published'
            ? { status: 'published', publishedVersion: version }
            : {}),
          indexState: model ? 'indexed' : 'failed',
          indexError: model ? null : 'EMBEDDINGS_NOT_CONFIGURED',
          indexedAt: new Date(),
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      if (action === 'document.published') {
        await tx.aiDocumentVersion.update({
          where: { documentId_version: { documentId: id, version } },
          data: { publishedAt: new Date() },
        });
      }
      await audit(tx, actorId, action, 'document', id, { version, passages: chunks.length });
    });
  }

  async publish(actorId: string, id: string, version: number): Promise<DocumentDetails> {
    const row = await this.db.read((client) => client.aiDocument.findUnique({ where: { id } }));
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    if (row.status === 'archived') throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVED' });
    if (row.latestVersion !== version) throw new StudioError('REVISION_CONFLICT');
    await this.index(actorId, id, version, 'document.published');
    return this.get(id);
  }

  async reindex(actorId: string, id: string): Promise<DocumentDetails> {
    const row = await this.db.read((client) => client.aiDocument.findUnique({ where: { id } }));
    if (!row) throw new StudioError('STUDIO_NOT_FOUND');
    if (row.publishedVersion === null || row.status === 'archived') {
      throw new StudioError('STATE_CONFLICT', { reason: 'NOT_PUBLISHED' });
    }
    await this.index(actorId, id, row.publishedVersion, 'document.reindexed');
    return this.get(id);
  }

  /** Copies an earlier version on top; with `publish` it goes live at once (rollback). */
  async restore(
    actorId: string,
    id: string,
    version: number,
    publish: boolean,
  ): Promise<DocumentDetails> {
    const found = await this.db.read(async (client) => ({
      row: await client.aiDocument.findUnique({ where: { id } }),
      version: await client.aiDocumentVersion.findUnique({
        where: { documentId_version: { documentId: id, version } },
        select: { data: true },
      }),
    }));
    if (!found.row || !found.version) throw new StudioError('STUDIO_NOT_FOUND');
    const input = documentInput.parse(found.version.data);
    const updated = await this.update(
      actorId,
      id,
      found.row.latestVersion,
      input,
      `Restored version ${version}`,
    );
    return publish ? this.publish(actorId, id, updated.latestVersion) : updated;
  }

  /** Takes a document out of the assistant; its passages go with it. */
  async archive(actorId: string, id: string): Promise<DocumentDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status === 'archived') throw new StudioError('STATE_CONFLICT');
      await tx.aiChunk.deleteMany({ where: { documentId: id } });
      await tx.aiDocument.update({
        where: { id },
        data: {
          status: 'archived',
          publishedVersion: null,
          indexState: 'none',
          indexError: null,
          updatedBy: actorId,
          updatedAt: new Date(),
        },
      });
      await audit(tx, actorId, 'document.archived', 'document', id);
    });
    return this.get(id);
  }

  /** Brings an archived document back as a draft; publishing makes it searchable again. */
  async unarchive(actorId: string, id: string): Promise<DocumentDetails> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.status !== 'archived') throw new StudioError('STATE_CONFLICT');
      await tx.aiDocument.update({
        where: { id },
        data: { status: 'draft', updatedBy: actorId, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'document.unarchived', 'document', id);
    });
    return this.get(id);
  }

  /** Deletes a document that is not live, with every version and passage. */
  async remove(actorId: string, id: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const row = await this.lock(tx, id);
      if (row.publishedVersion !== null) {
        throw new StudioError('STATE_CONFLICT', { reason: 'ARCHIVE_FIRST' });
      }
      await tx.aiDocument.delete({ where: { id } });
      await audit(tx, actorId, 'document.deleted', 'document', id);
    });
  }
}
