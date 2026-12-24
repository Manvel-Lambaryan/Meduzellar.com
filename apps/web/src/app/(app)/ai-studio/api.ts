/**
 * Same-origin client for AI Studio (`/api/v1/ai/studio`, MA-DEC-044). The server checks the
 * account's studio role on every request; these screens only show what it allows. Types mirror
 * apps/api/src/ai/studio.
 */
import { call, upload, type MessengerError, type Result } from '../../chat/live/api';

export type Role = 'viewer' | 'editor' | 'admin' | 'owner';

const order: readonly Role[] = ['viewer', 'editor', 'admin', 'owner'];
export const can = (role: Role | null, needed: Role) =>
  role !== null && order.indexOf(role) >= order.indexOf(needed);

export type StudioError = MessengerError & {
  message?: string;
  details?: { findings?: Finding[]; reason?: string; id?: string };
};

/** JSON requests. Writes without fields still say they are JSON, as the API requires. */
export function studio<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown } = {},
): Promise<Result<T>> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  const body = init.body ?? (method === 'POST' || method === 'PUT' ? {} : undefined);
  return call<T>(`ai/studio/${path}`, { method, ...(body === undefined ? {} : { body }) });
}

export const uploadDocument = (query: URLSearchParams, file: Blob) =>
  upload<DocumentDetails>(`ai/studio/knowledge/upload?${query}`, file, 'application/octet-stream');

const words: Record<string, string> = {
  STUDIO_UNAVAILABLE: 'AI Studio isn’t configured on this server.',
  STUDIO_FORBIDDEN: 'Your role doesn’t allow this.',
  STUDIO_NOT_FOUND: 'That item no longer exists.',
  STUDIO_INVALID: 'Check the fields and try again.',
  VALIDATION_FAILED: 'Check the fields and try again.',
  REVISION_CONFLICT: 'It changed since you loaded it. Reload, then make your change again.',
  STATE_CONFLICT: 'That isn’t possible in its current state.',
  DUPLICATE_CONTENT: 'The same content already exists.',
  CHECKS_FAILED: 'Publication checks failed. Fix the findings first.',
  FILE_TOO_LARGE: 'The file is larger than 5 MB.',
  UNSUPPORTED_FILE: 'Use a PDF, DOCX, Markdown or plain text file.',
  EXTRACTION_FAILED: 'No readable text could be read from the file.',
  INDEXING_FAILED: 'Indexing failed. The published version didn’t change.',
  EVALUATION_RUNNING: 'An evaluation is already running.',
  RATE_LIMITED: 'Too many changes in a short time. Wait a minute.',
  UNAUTHENTICATED: 'Your session has ended. Sign in again.',
  NETWORK: 'The connection was lost. Nothing was changed.',
};

const reasons: Record<string, string> = {
  NOTHING_TO_PUBLISH: 'There is nothing to publish: the draft matches the live version.',
  NOT_AVAILABLE: 'Meduzellar can’t perform that action yet.',
  CONFIRMATION_REQUIRED: 'This action always asks for confirmation.',
  ADD_A_CORRECTION_FIRST: 'Write a correction first.',
};

/** A refusal in words, never a raw server message. */
export function problem(error: StudioError): string {
  const reason = error.details?.reason ?? error.reason;
  return (
    (reason && reasons[reason]) ?? words[error.code] ?? 'Something went wrong. Nothing was changed.'
  );
}

export type Finding = {
  code: string;
  severity: 'error' | 'warning';
  path: string;
  message: string;
};
export type Change = { path: string; label: string; before: unknown; after: unknown };

export type Language = 'en' | 'hy' | 'ru';
export const languageNames: Record<Language, string> = {
  en: 'English',
  hy: 'Armenian',
  ru: 'Russian',
};

export type Instruction = {
  id: string;
  title: string;
  category: string;
  text: string;
  enabled: boolean;
};

export type ReleaseConfig = {
  identity: {
    name: string;
    description: string;
    brand: string;
    personality: string;
    positioning: string;
    languages: Language[];
    defaultLanguage: 'auto' | Language;
    providerDisclosure: 'when-asked' | 'proactive';
  };
  behavior: {
    formality: 'casual' | 'neutral' | 'formal';
    conciseness: 'brief' | 'balanced' | 'thorough';
    technicalDepth: 'plain' | 'balanced' | 'technical';
    greeting: 'none' | 'brief' | 'warm';
    followUps: boolean;
    formatting: 'plain' | 'markdown';
    uncertainty: 'state' | 'ask';
    unsupportedFeatures: string;
    competitors: 'factual' | 'decline';
    terminology: Array<{ term: string; guidance: string }>;
  };
  instructions: Instruction[];
  model: {
    provider: 'gemini';
    model: string;
    temperature: number | null;
    maxOutputTokens: number;
    timeoutSeconds: number;
    idleTimeoutSeconds: number;
    retries: number;
    streaming: boolean;
    contextTurns: number;
    contextChars: number;
    pricing: { inputPerMillion: number; outputPerMillion: number } | null;
  };
  retrieval: {
    enabled: boolean;
    chunkChars: number;
    overlapChars: number;
    topK: number;
    minSimilarity: number;
    contextChars: number;
  };
  answers: { semanticThreshold: number; referenceThreshold: number; maxReferences: number };
};

export type ConfigState = {
  live: { release: number; config: ReleaseConfig };
  draft: {
    config: ReleaseConfig;
    revision: number;
    status: 'editing' | 'review';
    updatedAt: string;
  };
  changes: Change[];
  findings: Finding[];
  options: {
    categories: Array<{ id: string; name: string }>;
    languages: Array<{ id: Language; name: string }>;
    models: string[];
  };
};

export type ReleaseSummary = {
  number: number;
  note: string;
  restoredFrom: number | null;
  createdBy: string;
  createdAt: string;
};

export type EvaluationRun = {
  id: string;
  mode: 'draft' | 'live';
  release: number | null;
  draftRevision: number | null;
  total: number;
  passed: number;
  failed: number;
  mandatoryFailed: number;
  done: number;
  createdAt: string;
  finishedAt: string | null;
  interrupted: boolean;
};

export type EvaluationResult = {
  caseId: string;
  name: string;
  category: string;
  mandatory: boolean;
  status: string;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  answer: string | null;
  latencyMs: number | null;
};

export type Overview = {
  role: Role;
  name: string;
  release: number;
  draft: { status: 'editing' | 'review'; changes: number };
  model: { configured: boolean; model: string; embeddingModel: string };
  knowledge: { published: number; passages: number; drafts: number; needReindex: number };
  answers: { published: number; drafts: number };
  feedback: { new: number };
  evaluation: { cases: number; lastRun: EvaluationRun | null };
};

export type FeatureStatus = 'available' | 'beta' | 'development' | 'planned' | 'unavailable';

export type DocumentFields = {
  title: string;
  category: string;
  tags: string[];
  language: Language | 'mixed';
  visibility: 'members' | 'internal';
  featureStatus: FeatureStatus | null;
  sourceType: string;
};

export type DocumentSummary = DocumentFields & {
  id: string;
  status: string;
  latestVersion: number;
  publishedVersion: number | null;
  indexState: string;
  indexError: string | null;
  indexedAt: string | null;
  passages: number;
  stale: boolean;
  updatedAt: string;
};

export type DocumentDetails = DocumentSummary & {
  content: string;
  versions: Array<{
    version: number;
    note: string;
    fileName: string | null;
    fileSize: number | null;
    createdAt: string;
    publishedAt: string | null;
  }>;
};

export type Passage = {
  chunkId: string;
  documentId: string;
  title: string;
  heading: string;
  content: string;
  featureStatus: string | null;
  similarity: number | null;
  matched: number;
  selected: boolean;
  skipped?: 'BELOW_THRESHOLD' | 'DUPLICATE' | 'OVER_LIMIT' | 'OVER_BUDGET';
};

export type Retrieval = { mode: 'off' | 'vector' | 'keyword'; passages: Passage[] };

export type AnswerContent = { question: string; alternatives: string[]; answer: string };

export type AnswerData = {
  intent: string;
  category: string;
  tags: string[];
  priority: number;
  mode: 'exact' | 'semantic' | 'reference';
  kind: 'text' | 'action';
  threshold: number | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: Partial<Record<Language, AnswerContent>>;
  action: { tool: string; args: Record<string, unknown> } | null;
};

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
    createdAt: string;
    publishedAt: string | null;
  }>;
  conflicts?: Array<{ answerId: string; question: string; priority: number }>;
};

export type MatchSummary = {
  answerId: string;
  intent: string;
  mode: string;
  priority: number;
  language: Language;
  matchedQuestion: string;
  similarity: number;
  threshold: number;
};

export type MatchReport = {
  language: Language;
  embeddingConfigured: boolean;
  embeddingError: string | null;
  chosen:
    | (MatchSummary & {
        why: 'EXACT' | 'SEMANTIC';
        answer: AnswerContent & { language: Language };
        action: AnswerData['action'];
      })
    | null;
  exact: MatchSummary[];
  similar: MatchSummary[];
  referenceThreshold: number;
};

export type Rehearsal = {
  source: 'approved' | 'model' | 'none';
  text: string;
  finish: string | null;
  action: {
    tool: string;
    title: string;
    args: Record<string, unknown>;
    confirm: boolean;
    refused: string | null;
  } | null;
  answer: { id: string; intent: string; mode: string; similarity: number } | null;
  sources: Array<{ id: string; title: string }>;
  trace: {
    language: Language;
    release: number;
    model: string;
    embedded: boolean;
    examples: number;
    retrieval?: Retrieval;
    functions: string[];
  } | null;
  leaked: boolean;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  firstTokenMs: number | null;
  estimatedCostUsd: number | null;
};

export type Expectation = {
  contains: string[];
  containsAny: string[];
  absent: string[];
  language: Language | null;
  tool: string | null;
  noAction: boolean;
  answerIntent: string | null;
  source: string | null;
};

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

export type TestCase = {
  id: string;
  name: string;
  category: (typeof caseCategories)[number];
  language: Language;
  messages: Array<{ role: 'user' | 'assistant'; text: string }>;
  expect: Expectation;
  mandatory: boolean;
  active: boolean;
};

export type Feedback = {
  id: string;
  kind: 'up' | 'down' | 'incorrect' | 'poor';
  status: 'new' | 'reviewing' | 'resolved' | 'dismissed';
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
};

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

export type ModelInfo = {
  providers: Array<{
    id: string;
    name: string;
    implemented: boolean;
    capabilities: Record<string, boolean>;
    models: string[];
    embeddingModels: string[];
  }>;
  keyConfigured: boolean;
  embeddingModel: string;
  limits: {
    monthlyMessages: number;
    dailyRequests: number;
    maxOutputTokens: number;
    dailyEmbeddings: number;
  };
  model: string;
};

export type Member = { accountId: string; role: Role; fixed: boolean };

export type AuditEvent = {
  id: string;
  actorId: string;
  action: string;
  entity: string;
  entityId: string | null;
  details: unknown;
  createdAt: string;
};

export type ToolInfo = {
  id: string;
  title: string;
  description: string;
  risk: 'low' | 'consequential';
  available: boolean;
  sample: boolean;
  mayStartChat: boolean;
  output: string;
  parameters: Record<string, unknown>;
  enabled: boolean;
  audience: 'everyone' | 'office' | 'studio';
  confirm: boolean;
  recent: Record<string, number>;
};

export type ToolHistoryEntry = {
  id: string;
  tool: string;
  risk: string;
  status: string;
  source: string;
  errorCode: string | null;
  summary: unknown;
  userRef: string;
  createdAt: string;
  updatedAt: string;
};
