/**
 * Finds the published passages that answer a question (MA-DEC-044). Only the current version
 * of documents that are not archived, and only the visibility the caller may see: internal
 * documents never reach the public assistant. Vector search when the question has a vector,
 * otherwise keyword search.
 */
import { Prisma } from '../../generated/prisma/client.js';
import type { ReleaseConfig } from '../studio/configuration.js';
import type { StudioDatabase } from '../studio/database.js';
import { pipelineVersion, vectorLiteral } from './indexer.js';
import { normalizeQuestion, searchTerms, termPrefix } from './text.js';

export type Visibility = 'members' | 'internal';

export type Passage = {
  chunkId: string;
  documentId: string;
  title: string;
  heading: string;
  content: string;
  featureStatus: string | null;
  language: string;
  similarity: number | null;
  /** Meaningful words of the question found in the passage. */
  matched: number;
  selected: boolean;
  skipped?: 'BELOW_THRESHOLD' | 'DUPLICATE' | 'OVER_LIMIT' | 'OVER_BUDGET';
};

export type Retrieval = { mode: 'off' | 'vector' | 'keyword'; passages: Passage[] };

type Row = {
  id: string;
  document_id: string;
  title: string;
  heading: string;
  content: string;
  hash: string;
  feature_status: string | null;
  language: string;
  score: number;
};

export type RetrievalRequest = {
  question: string;
  vector?: { values: readonly number[]; model: string };
  visibility: readonly Visibility[];
  settings: ReleaseConfig['retrieval'];
};

const candidates = 40;

async function vectorRows(
  db: StudioDatabase,
  vector: { values: readonly number[]; model: string },
  visibility: readonly Visibility[],
): Promise<Row[]> {
  const literal = vectorLiteral(vector.values);
  return db.read(
    (client) => client.$queryRaw<Row[]>`
      SELECT c.id, c.document_id, d.title, c.heading, c.content, c.hash, d.feature_status,
             d.language, (1 - (c.embedding <=> ${literal}::vector))::float8 AS score
        FROM custom_ai.chunk c
        JOIN custom_ai.document d
          ON d.id = c.document_id AND d.published_version = c.version
       WHERE d.status <> 'archived'
         AND d.visibility IN (${Prisma.join([...visibility])})
         AND c.embedding_model = ${vector.model}
         AND c.pipeline = ${pipelineVersion}
       ORDER BY c.embedding <=> ${literal}::vector
       LIMIT ${candidates}`,
  );
}

async function keywordRows(
  db: StudioDatabase,
  terms: readonly string[],
  visibility: readonly Visibility[],
): Promise<Row[]> {
  // Terms are letters and digits only, so they can be quoted into the query safely.
  const query = terms.map((term) => `'${termPrefix(term)}':*`).join(' | ');
  return db.read(
    (client) => client.$queryRaw<Row[]>`
      SELECT c.id, c.document_id, d.title, c.heading, c.content, c.hash, d.feature_status,
             d.language, ts_rank_cd(c.search, q.query)::float8 AS score
        FROM custom_ai.chunk c
        JOIN custom_ai.document d
          ON d.id = c.document_id AND d.published_version = c.version
       CROSS JOIN to_tsquery('simple', ${query}) AS q(query)
       WHERE d.status <> 'archived'
         AND d.visibility IN (${Prisma.join([...visibility])})
         AND c.search @@ q.query
       ORDER BY score DESC, c.id
       LIMIT ${candidates}`,
  );
}

function matchedTerms(terms: readonly string[], text: string): number {
  const words = ` ${normalizeQuestion(text)}`;
  return terms.filter((term) => words.includes(` ${termPrefix(term)}`)).length;
}

export async function retrieve(
  db: StudioDatabase,
  { question, vector, visibility, settings }: RetrievalRequest,
): Promise<Retrieval> {
  if (!settings.enabled || !visibility.length) return { mode: 'off', passages: [] };
  const terms = searchTerms(question);
  const mode = vector ? 'vector' : 'keyword';
  if (mode === 'keyword' && !terms.length) return { mode, passages: [] };
  const rows = vector
    ? await vectorRows(db, vector, visibility)
    : await keywordRows(db, terms, visibility);

  const needed = Math.min(2, terms.length);
  const passages: Passage[] = rows.map((row) => ({
    chunkId: row.id,
    documentId: row.document_id,
    title: row.title,
    heading: row.heading,
    content: row.content,
    featureStatus: row.feature_status,
    language: row.language,
    similarity: vector ? row.score : null,
    matched: matchedTerms(terms, `${row.heading} ${row.content}`),
    selected: false,
  }));
  if (mode === 'keyword') {
    passages.sort((a, b) => b.matched - a.matched);
  }

  const hashes = new Map(rows.map((row) => [row.id, row.hash]));
  const seen = new Set<string>();
  let chosen = 0;
  let chars = 0;
  for (const passage of passages) {
    const hash = hashes.get(passage.chunkId)!;
    const relevant = vector
      ? (passage.similarity ?? 0) >= settings.minSimilarity
      : passage.matched >= needed;
    if (!relevant) passage.skipped = 'BELOW_THRESHOLD';
    else if (seen.has(hash)) passage.skipped = 'DUPLICATE';
    else if (chosen >= settings.topK) passage.skipped = 'OVER_LIMIT';
    else if (chars + passage.content.length > settings.contextChars && chosen > 0) {
      passage.skipped = 'OVER_BUDGET';
    } else {
      passage.selected = true;
      seen.add(hash);
      chosen += 1;
      chars += passage.content.length;
    }
  }
  return { mode, passages };
}
