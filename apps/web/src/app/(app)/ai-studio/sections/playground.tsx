'use client';

/**
 * Trying configurations: the same pipeline as the assistant, on the draft, the live release or
 * an earlier one. Nothing here reaches anyone else, and actions are only shown, never run.
 */
import Link from 'next/link';
import { useState } from 'react';
import { Area, Button, PageHead, Select, Switch, Tabs, Tag } from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type Rehearsal,
  type ReleaseSummary,
  type StudioError,
} from '../api';
import { Notice, Panel } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import { CaseDialog, Evaluation, newCase, type CaseInput } from './evaluation';
import { Passages } from './retrieval';
import styles from '../ai-studio.module.css';

type Turn = { role: 'user' | 'assistant'; text: string };
type Run = { label: string; result: Rehearsal | null; error: string | null };

const sources = { approved: 'Approved answer', model: 'Model', none: 'No answer' } as const;

function Result({ run, onSave }: { run: Run; onSave: () => void }) {
  const { result } = run;
  if (!result) {
    return (
      <article className={styles.result}>
        <h3>{run.label}</h3>
        <Notice tone="bad">{run.error}</Notice>
      </article>
    );
  }
  const trace = result.trace;
  return (
    <article className={styles.result} aria-label={`Answer with ${run.label}`}>
      <header>
        <h3>{run.label}</h3>
        <Tag tone={result.source === 'none' ? 'bad' : 'blue'}>{sources[result.source]}</Tag>
      </header>
      {result.error ? <Notice tone="bad">Failed: {result.error}</Notice> : null}
      {result.leaked ? (
        <Notice tone="bad">The answer quoted the internal instruction marker.</Notice>
      ) : null}
      {result.text ? <p className={styles.answerText}>{result.text}</p> : null}
      {result.action ? (
        <p className={styles.meta}>
          {result.action.refused ? (
            <Tag tone="warn">refused: {result.action.refused}</Tag>
          ) : (
            <Tag tone="ok">{result.action.confirm ? 'asks first' : 'runs'}</Tag>
          )}
          <span>
            Proposes {result.action.title}: <code>{JSON.stringify(result.action.args)}</code>
          </span>
        </p>
      ) : null}
      {result.answer ? (
        <p className={styles.meta}>
          Approved answer{' '}
          <Link href={`/ai-studio/answers?id=${result.answer.id}`}>{result.answer.intent}</Link> (
          {result.answer.mode}, similarity {result.answer.similarity.toFixed(3)})
        </p>
      ) : null}
      {result.sources.length ? (
        <p className={styles.meta}>
          Sources:{' '}
          {result.sources.map((source) => (
            <Link key={source.id} href={`/ai-studio/knowledge?id=${source.id}`}>
              {source.title}
            </Link>
          ))}
        </p>
      ) : null}
      <dl className={styles.metrics}>
        <div>
          <dt>Time</dt>
          <dd>{result.latencyMs} ms</dd>
        </div>
        <div>
          <dt>First words</dt>
          <dd>{result.firstTokenMs === null ? '—' : `${result.firstTokenMs} ms`}</dd>
        </div>
        <div>
          <dt>Tokens in / out</dt>
          <dd>
            {result.inputTokens ?? '—'} / {result.outputTokens ?? '—'}
          </dd>
        </div>
        <div>
          <dt>Estimated cost</dt>
          <dd>
            {result.estimatedCostUsd === null
              ? 'no prices set'
              : `$${result.estimatedCostUsd.toFixed(6)}`}
          </dd>
        </div>
      </dl>
      {trace ? (
        <details>
          <summary>What the model was given</summary>
          <p className={styles.meta}>
            Model {trace.model} · question language {trace.language} ·{' '}
            {trace.embedded ? 'vector search' : 'keyword search'} · {trace.examples} example answers
            · {trace.functions.length} actions offered
          </p>
          {trace.retrieval ? <Passages retrieval={trace.retrieval} /> : null}
        </details>
      ) : null}
      <Button onClick={onSave}>Save as test case</Button>
    </article>
  );
}

function Conversation() {
  const releases = useLoad<{ live: number; releases: ReleaseSummary[] }>('releases');
  const config = useLoad<{ options: { models: string[] } }>('config');
  const [target, setTarget] = useState('draft');
  const [compare, setCompare] = useState('none');
  const [model, setModel] = useState('');
  const [internal, setInternal] = useState(false);
  const [useAnswers, setUseAnswers] = useState(true);
  const [useRetrieval, setUseRetrieval] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<CaseInput | null>(null);
  const targets = [
    { id: 'draft', label: 'Draft' },
    { id: 'live', label: 'Live' },
    ...(releases.data?.releases ?? []).map((r) => ({
      id: String(r.number),
      label: `Release ${r.number}`,
    })),
  ];
  const label = (id: string) => targets.find((t) => t.id === id)?.label ?? id;

  const ask = async () => {
    const text = question.trim();
    if (!text) return;
    setBusy(true);
    setRuns([]);
    const messages: Turn[] = [...turns, { role: 'user', text }];
    setTurns(messages);
    setQuestion('');
    const wanted = [target, ...(compare !== 'none' && compare !== target ? [compare] : [])];
    const results: Run[] = [];
    // One at a time: each answer spends from the same daily quota.
    for (const id of wanted) {
      const answer = await studio<Rehearsal>('playground', {
        body: {
          messages: messages.slice(-10),
          config: id === 'draft' || id === 'live' ? id : Number(id),
          ...(model ? { model } : {}),
          includeInternal: internal,
          useAnswers,
          useRetrieval,
        },
      });
      results.push(
        answer.ok
          ? { label: label(id), result: answer.data, error: null }
          : { label: label(id), result: null, error: problem(answer.error as StudioError) },
      );
      setRuns([...results]);
    }
    const first = results[0]?.result;
    if (first?.text) setTurns([...messages, { role: 'assistant', text: first.text }]);
    setBusy(false);
  };

  return (
    <>
      <Panel title="Settings">
        <div className={styles.formGrid}>
          <Select label="Configuration" value={target} options={targets} onChange={setTarget} />
          <Select
            label="Compare with"
            value={compare}
            options={[{ id: 'none', label: 'Nothing' }, ...targets.filter((t) => t.id !== target)]}
            onChange={setCompare}
          />
          <Select
            label="Model"
            value={model}
            options={[
              { id: '', label: 'The configured model' },
              ...(config.data?.options.models ?? []),
            ]}
            onChange={setModel}
          />
          <div className={styles.switchRow}>
            <span>Approved answers</span>
            <Switch label="Approved answers" checked={useAnswers} onChange={setUseAnswers} />
          </div>
          <div className={styles.switchRow}>
            <span>Knowledge base</span>
            <Switch label="Knowledge base" checked={useRetrieval} onChange={setUseRetrieval} />
          </div>
          <div className={styles.switchRow}>
            <span>Internal documents</span>
            <Switch label="Internal documents" checked={internal} onChange={setInternal} />
          </div>
        </div>
      </Panel>
      <Panel
        title="Conversation"
        actions={
          turns.length ? (
            <Button
              kind="quiet"
              onClick={() => {
                setTurns([]);
                setRuns([]);
              }}
            >
              Start again
            </Button>
          ) : null
        }
      >
        <ol className={styles.turns} aria-label="Playground conversation">
          {turns.map((turn, index) => (
            <li key={index} data-role={turn.role}>
              <strong>{turn.role === 'user' ? 'You' : 'Assistant'}</strong>
              <p>{turn.text}</p>
            </li>
          ))}
        </ol>
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            void ask();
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
            <Button type="submit" kind="primary" disabled={busy || !question.trim()}>
              {busy ? 'Answering…' : 'Ask'}
            </Button>
          </div>
        </form>
      </Panel>
      {runs.length ? (
        <div className={styles.results} data-pair={runs.length > 1 || undefined}>
          {runs.map((run) => (
            <Result
              key={run.label}
              run={run}
              onSave={() => {
                const asked = [...turns].reverse().find((turn) => turn.role === 'user')?.text ?? '';
                setSaving({
                  ...newCase(asked),
                  language: run.result?.trace?.language ?? 'en',
                  expect: {
                    ...newCase().expect,
                    tool: run.result?.action?.refused ? null : (run.result?.action?.tool ?? null),
                    answerIntent: run.result?.answer?.intent ?? null,
                  },
                });
              }}
            />
          ))}
        </div>
      ) : null}
      {saving ? (
        <CaseDialog initial={saving} onSaved={() => {}} onClose={() => setSaving(null)} />
      ) : null}
    </>
  );
}

export function Playground({ evaluation }: { evaluation: boolean }) {
  const { role } = useStudio();
  const [tab, setTab] = useState<'try' | 'evaluate'>(
    can(role, 'editor') && !evaluation ? 'try' : 'evaluate',
  );
  return (
    <>
      <PageHead
        title="Playground"
        text="Try questions and check the assistant before publishing."
      />
      <Tabs
        label="Playground"
        value={tab}
        onChange={setTab}
        tabs={
          can(role, 'editor')
            ? [
                { id: 'try' as const, label: 'Try it' },
                { id: 'evaluate' as const, label: 'Evaluation' },
              ]
            : [{ id: 'evaluate' as const, label: 'Evaluation' }]
        }
      />
      {tab === 'try' ? <Conversation /> : <Evaluation role={role} />}
    </>
  );
}
