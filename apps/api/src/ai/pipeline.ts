/**
 * From a question to what answers it (MA-DEC-044): an approved answer, or a model request with
 * the published instructions, the authorized knowledge and the permitted functions. Chat,
 * playground and evaluation all go through here.
 */
import { Logger } from '@nestjs/common';
import type { AiRequest, EmbeddingProvider } from './provider.js';
import { retrieve, type Retrieval, type Visibility } from './rag/retrieval.js';
import { detectLanguage } from './rag/text.js';
import { buildContext, type ChatMessage } from './rules.js';
import {
  localizedAnswer,
  type AnswerData,
  type AnswerService,
  type Match,
} from './studio/answers.js';
import type { StudioRole } from './studio/access.js';
import { composeSystemInstruction, type Example, type KnowledgeSource } from './studio/compose.js';
import type { Language, ReleaseConfig } from './studio/configuration.js';
import type { StudioDatabase } from './studio/database.js';
import type { Live } from './studio/releases.js';
import type { Caller, ToolEngine } from './tools/engine.js';
import type { UsageRecorder } from './usage.js';

/** What the studio adds to the assistant; without it the built-in configuration applies. */
export type AssistantStudio = {
  live(): Promise<Live>;
  role(accountId: string): Promise<StudioRole | null>;
  db: StudioDatabase;
  answers: AnswerService;
  tools: ToolEngine;
  embeddings: EmbeddingProvider | undefined;
  /** Counts embedding requests against the day's allowance. */
  spendEmbeddings(texts: number): Promise<void>;
  usage: UsageRecorder;
};

export type PipelineInput = {
  config: ReleaseConfig;
  release: number;
  messages: readonly ChatMessage[];
  /** Which documents may be searched: chat sees only `members`. */
  visibility: readonly Visibility[];
  /** Who the actions are for; absent: no functions are offered. */
  caller?: Caller | undefined;
  useAnswers: boolean;
  /** Exact matches already looked up for this question. */
  exact?: Match[] | undefined;
  useRetrieval: boolean;
  model: string;
  maxOutputTokens: number;
  signal: AbortSignal;
};

export type Source = { id: string; title: string };

export type MatchSummary = {
  answerId: string;
  intent: string;
  mode: AnswerData['mode'];
  priority: number;
  language: Language;
  matchedQuestion: string;
  similarity: number;
};

export type Trace = {
  language: Language;
  release: number;
  model: string;
  embedded: boolean;
  exact: MatchSummary[];
  similar: MatchSummary[];
  examples: number;
  retrieval?: Retrieval;
  functions: string[];
};

export type Approved = {
  match: Match;
  language: Language;
  text: string;
  action: { tool: string; args: Record<string, unknown> } | null;
};

export type Prepared = {
  language: Language;
  approved?: Approved | undefined;
  request?: AiRequest | undefined;
  sources: Source[];
  trace: Trace;
};

const log = new Logger('Assistant');

const summary = (match: Match): MatchSummary => ({
  answerId: match.answerId,
  intent: match.intent,
  mode: match.mode,
  priority: match.priority,
  language: match.language,
  matchedQuestion: match.matchedQuestion,
  similarity: match.similarity,
});

export const questionOf = (messages: readonly ChatMessage[]) => messages.at(-1)!.text.trim();

/** A short follow-up ("and the price?") is searched together with the question before it. */
function searchText(messages: readonly ChatMessage[]): string {
  const question = questionOf(messages);
  if (question.length >= 48) return question;
  const previous = messages
    .slice(0, -1)
    .reverse()
    .find((message) => message.role === 'user' && message.text.trim());
  return previous ? `${previous.text.trim().slice(0, 500)}\n${question}` : question;
}

function approved(match: Match, language: Language): { language: Language; approved: Approved } {
  const content = localizedAnswer(match.data, language, match.language);
  return {
    language: content.language,
    approved: {
      match,
      language: content.language,
      text: content.answer,
      action: match.data.kind === 'action' ? match.data.action : null,
    },
  };
}

/** Embeds the search text; without vectors the pipeline goes on with keywords. */
async function embedQuestion(
  studio: AssistantStudio,
  text: string,
  signal: AbortSignal,
): Promise<number[] | undefined> {
  if (!studio.embeddings) return undefined;
  try {
    await studio.spendEmbeddings(1);
    const [vector] = await studio.embeddings.embed(
      [{ text: text.slice(0, 6000) }],
      'query',
      signal,
    );
    return vector;
  } catch (error) {
    log.warn(`Search without vectors: ${(error as { code?: string }).code ?? 'unavailable'}`);
    return undefined;
  }
}

export async function prepare(
  studio: AssistantStudio | undefined,
  input: PipelineInput,
): Promise<Prepared> {
  const { config, messages } = input;
  const question = questionOf(messages);
  const language = detectLanguage(question);
  const trace: Trace = {
    language,
    release: input.release,
    model: input.model,
    embedded: false,
    exact: [],
    similar: [],
    examples: 0,
    functions: [],
  };
  const examples: Example[] = [];
  let knowledge: KnowledgeSource[] | undefined;
  let sources: Source[] = [];

  if (studio && input.useAnswers) {
    const exact = input.exact ?? (await studio.answers.exact(question));
    trace.exact = exact.map(summary);
    if (exact[0]) {
      return { ...approved(exact[0], language), sources, trace };
    }
  }

  let vector: number[] | undefined;
  const searching =
    studio && (input.useAnswers || (input.useRetrieval && config.retrieval.enabled));
  if (searching) {
    vector = await embedQuestion(studio, searchText(messages), input.signal);
    trace.embedded = vector !== undefined;
  }
  const model = studio?.embeddings?.model;

  if (studio && input.useAnswers && vector && model) {
    // A short follow-up isn't matched on its own words against approved questions.
    const similar = await studio.answers.similar(vector, model);
    trace.similar = similar.map(summary);
    const { semanticThreshold, referenceThreshold, maxReferences } = config.answers;
    const chosen = similar.find(
      (match) =>
        match.mode === 'semantic' && match.similarity >= (match.threshold ?? semanticThreshold),
    );
    if (chosen && searchText(messages) === question) {
      return { ...approved(chosen, language), sources, trace };
    }
    for (const match of similar) {
      if (examples.length >= maxReferences) break;
      if (match.similarity < referenceThreshold) continue;
      const content = localizedAnswer(match.data, language, match.language);
      examples.push({ question: content.question, answer: content.answer });
    }
    trace.examples = examples.length;
  }

  if (studio && input.useRetrieval && config.retrieval.enabled) {
    const request = {
      question: searchText(messages),
      visibility: input.visibility,
      settings: config.retrieval,
    };
    let retrieval = await retrieve(studio.db, {
      ...request,
      ...(vector && model ? { vector: { values: vector, model } } : {}),
    });
    // Nothing has vectors yet: fall back to words.
    if (vector && !retrieval.passages.length) retrieval = await retrieve(studio.db, request);
    trace.retrieval = retrieval;
    const selected = retrieval.passages.filter((passage) => passage.selected);
    knowledge = selected.map((passage) => ({
      title: passage.heading || passage.title,
      status: passage.featureStatus,
      content: passage.content,
    }));
    sources = [...new Map(selected.map((passage) => [passage.documentId, passage.title]))].map(
      ([id, title]) => ({ id, title }),
    );
  }

  const tools = studio && input.caller ? await studio.tools.declarations(input.caller) : undefined;
  trace.functions = tools?.map((tool) => tool.name) ?? [];

  return {
    language,
    sources,
    trace,
    request: {
      system: composeSystemInstruction(config, {
        knowledge,
        examples,
        tools: Boolean(tools?.length),
      }),
      messages: buildContext(messages, config.model),
      signal: input.signal,
      model: input.model,
      maxOutputTokens: input.maxOutputTokens,
      ...(config.model.temperature === null ? {} : { temperature: config.model.temperature }),
      ...(tools?.length ? { tools } : {}),
    },
  };
}
