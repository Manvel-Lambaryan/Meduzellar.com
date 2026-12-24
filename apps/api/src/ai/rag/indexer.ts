/** Turns a document version into searchable passages with vectors (MA-DEC-044). */
import { uuidv7 } from '../../identity/crypto.js';
import type { EmbeddingProvider } from '../provider.js';
import type { Tx } from '../studio/database.js';
import { chunkDocument, type Chunk, type ChunkSettings } from './chunk.js';
import { sha256Hex } from './text.js';

/** Changes when chunking or embedding input changes; older passages are then reindexed. */
export const pipelineVersion = 'p1';

export type PreparedChunk = Chunk & { hash: string; embedding: number[] | null };

export async function prepareChunks(
  title: string,
  text: string,
  settings: ChunkSettings,
  embeddings: EmbeddingProvider | undefined,
): Promise<PreparedChunk[]> {
  const chunks = chunkDocument(title, text, settings);
  const vectors = embeddings
    ? await embeddings.embed(
        chunks.map((chunk) => ({ title: chunk.heading, text: chunk.content })),
        'document',
      )
    : undefined;
  return chunks.map((chunk, index) => ({
    ...chunk,
    hash: sha256Hex(chunk.content),
    embedding: vectors?.[index] ?? null,
  }));
}

/** pgvector's text form. */
export const vectorLiteral = (vector: readonly number[]) => `[${vector.join(',')}]`;

export async function writeChunks(
  tx: Tx,
  documentId: string,
  version: number,
  chunks: readonly PreparedChunk[],
  model: string | undefined,
): Promise<void> {
  if (!chunks.length) return;
  const rows = chunks.map((chunk) => ({
    id: uuidv7(),
    document_id: documentId,
    version,
    ordinal: chunk.ordinal,
    heading: chunk.heading,
    content: chunk.content,
    hash: chunk.hash,
    embedding: chunk.embedding ? vectorLiteral(chunk.embedding) : null,
    embedding_model: chunk.embedding ? (model ?? null) : null,
    pipeline: pipelineVersion,
  }));
  await tx.$executeRaw`
    INSERT INTO custom_ai.chunk
      (id, document_id, version, ordinal, heading, content, hash, embedding, embedding_model, pipeline)
    SELECT id, document_id, version, ordinal, heading, content, hash, embedding, embedding_model, pipeline
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r(
        id uuid, document_id uuid, version int, ordinal int, heading text, content text,
        hash text, embedding vector(768), embedding_model text, pipeline text)`;
}
