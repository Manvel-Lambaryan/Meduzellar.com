'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  Area,
  Button,
  Field,
  PageHead,
  Select,
  Switch,
  Tag,
} from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type Passage,
  type Retrieval,
  type ReleaseConfig,
  type StudioError,
} from '../api';
import { DraftBar, useDraft } from '../draft';
import { Notice, Panel, Resource } from '../parts';
import { useStudio } from '../shell';
import styles from '../ai-studio.module.css';

const skipped: Record<NonNullable<Passage['skipped']>, string> = {
  BELOW_THRESHOLD: 'below the threshold',
  DUPLICATE: 'duplicate passage',
  OVER_LIMIT: 'over the passage limit',
  OVER_BUDGET: 'over the text budget',
};

export function Passages({ retrieval }: { retrieval: Retrieval }) {
  if (!retrieval.passages.length) {
    return <p className={styles.muted}>No passage matched ({retrieval.mode} search).</p>;
  }
  return (
    <ol className={styles.passages} aria-label={`Passages found by ${retrieval.mode} search`}>
      {retrieval.passages.map((passage) => (
        <li key={passage.chunkId} data-off={!passage.selected || undefined}>
          <p className={styles.meta}>
            <Tag tone={passage.selected ? 'ok' : 'plain'}>
              {passage.selected ? 'used' : skipped[passage.skipped!]}
            </Tag>
            <Link href={`/ai-studio/knowledge?id=${passage.documentId}`}>{passage.title}</Link>
            {passage.heading ? <span>{passage.heading}</span> : null}
            <span>
              {passage.similarity === null
                ? `${passage.matched} words matched`
                : `similarity ${passage.similarity.toFixed(3)}`}
            </span>
          </p>
          <p className={styles.excerpt}>{passage.content}</p>
        </li>
      ))}
    </ol>
  );
}

type TestResult = {
  embeddingConfigured: boolean;
  embeddingError: string | null;
  retrieval: Retrieval;
};

function Test() {
  const [question, setQuestion] = useState('');
  const [internal, setInternal] = useState(false);
  const [source, setSource] = useState<'live' | 'draft'>('live');
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    const answer = await studio<TestResult>('retrieval/test', {
      body: { question: question.trim(), includeInternal: internal, source },
    });
    setBusy(false);
    if (answer.ok) setResult(answer.data);
    else setError(problem(answer.error as StudioError));
  };
  return (
    <Panel title="Test retrieval" text="Which passages a question would give the model, and why.">
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (question.trim()) void run();
        }}
      >
        <Area
          label="Question"
          rows={2}
          maxLength={4000}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <div className={styles.actions}>
          <Select
            label="Settings"
            value={source}
            options={[
              { id: 'live', label: 'Live settings' },
              { id: 'draft', label: 'Draft settings' },
            ]}
            onChange={setSource}
          />
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={internal}
              onChange={(event) => setInternal(event.target.checked)}
            />
            Include internal documents
          </label>
          <Button type="submit" kind="primary" disabled={busy || !question.trim()}>
            {busy ? 'Searching…' : 'Search'}
          </Button>
        </div>
      </form>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {result ? (
        <>
          {result.embeddingConfigured ? null : (
            <Notice tone="warn">
              No embedding service is configured, so this is a keyword search.
            </Notice>
          )}
          {result.embeddingError ? (
            <Notice tone="warn">
              The question couldn’t be embedded ({result.embeddingError}); keywords were used.
            </Notice>
          ) : null}
          <Passages retrieval={result.retrieval} />
        </>
      ) : null}
    </Panel>
  );
}

type Settings = ReleaseConfig['retrieval'];

export function RagEngine() {
  const { role } = useStudio();
  const draft = useDraft();
  const editable = can(role, 'editor');
  const retrieval = draft.config?.retrieval;
  const set = (change: Partial<Settings>) =>
    draft.edit((config) => ({ ...config, retrieval: { ...config.retrieval, ...change } }));
  const number = (label: string, key: keyof Settings, min: number, max: number, step = 1) =>
    retrieval ? (
      <Field
        label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={String(retrieval[key])}
        onChange={(event) => set({ [key]: Number(event.target.value) } as Partial<Settings>)}
      />
    ) : null;
  return (
    <>
      <PageHead
        title="RAG Engine"
        text="How the knowledge base is split, searched and given to the model."
      />
      <DraftBar role={role} />
      <Resource of={draft.state}>
        {() =>
          retrieval ? (
            <Panel title="Search settings">
              <fieldset className={styles.formGrid} disabled={!editable}>
                <div className={styles.switchRow}>
                  <span>Use the knowledge base</span>
                  <Switch
                    label="Use the knowledge base"
                    checked={retrieval.enabled}
                    disabled={!editable}
                    onChange={(enabled) => set({ enabled })}
                  />
                </div>
                {number('Passage size (characters)', 'chunkChars', 300, 4000, 50)}
                {number('Overlap (characters)', 'overlapChars', 0, 800, 10)}
                {number('Passages per question', 'topK', 1, 12)}
                {number('Lowest similarity', 'minSimilarity', 0, 1, 0.01)}
                {number('Knowledge budget (characters)', 'contextChars', 1000, 20_000, 500)}
              </fieldset>
              <Notice tone="info">
                A new passage size applies to documents when they are published or reindexed.
              </Notice>
            </Panel>
          ) : null
        }
      </Resource>
      {editable ? <Test /> : null}
    </>
  );
}
