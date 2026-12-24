'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Area, Button, Field, PageHead, Select, Tabs, Tag } from '../../../../components/shell/ui';
import {
  can,
  languageNames,
  problem,
  studio,
  type AnswerData,
  type AnswerDetails,
  type AnswerSummary,
  type Language,
  type MatchReport,
  type MatchSummary,
  type Role,
  type StudioError,
  type ToolInfo,
} from '../api';
import { Confirm, date, list, Notice, Panel, Resource, Status, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

const languages: Language[] = ['en', 'hy', 'ru'];
const emptyContent = { question: '', alternatives: [] as string[], answer: '' };
const empty: AnswerData = {
  intent: '',
  category: 'general',
  tags: [],
  priority: 50,
  mode: 'exact',
  kind: 'text',
  threshold: null,
  effectiveFrom: null,
  effectiveTo: null,
  content: { en: emptyContent },
  action: null,
};

const modeLabels = {
  exact: 'Exact wording only',
  semantic: 'Similar questions too',
  reference: 'Only guide the model',
} as const;

function Candidates({ label, items }: { label: string; items: MatchSummary[] }) {
  return (
    <Table
      label={label}
      rows={items}
      keyOf={(m) => `${m.answerId}-${m.matchedQuestion}`}
      empty={`No ${label.toLowerCase()}.`}
      columns={[
        {
          name: 'Intent',
          cell: (m) => <Link href={`/ai-studio/answers?id=${m.answerId}`}>{m.intent}</Link>,
        },
        { name: 'Question', cell: (m) => m.matchedQuestion, wide: true },
        { name: 'Mode', cell: (m) => m.mode },
        { name: 'Priority', cell: (m) => m.priority },
        { name: 'Similarity', cell: (m) => m.similarity.toFixed(3) },
      ]}
    />
  );
}

function Match() {
  const [question, setQuestion] = useState('');
  const [report, setReport] = useState<MatchReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    setError(null);
    const result = await studio<MatchReport>('answers/match', {
      body: { question: question.trim() },
    });
    setBusy(false);
    if (result.ok) setReport(result.data);
    else setError(problem(result.error as StudioError));
  };
  return (
    <Panel title="Which answer would a question get?" text="Published answers only.">
      <form
        className={styles.filters}
        onSubmit={(event) => {
          event.preventDefault();
          if (question.trim()) void run();
        }}
      >
        <Field
          label="Question"
          maxLength={4000}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Button type="submit" kind="primary" disabled={busy || !question.trim()}>
          {busy ? 'Checking…' : 'Check'}
        </Button>
      </form>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {report ? (
        <>
          {report.chosen ? (
            <Notice tone="info">
              <strong>{report.chosen.intent}</strong> answers it (
              {report.chosen.why === 'EXACT'
                ? 'the same words as one of its questions'
                : `similarity ${report.chosen.similarity.toFixed(3)} is at or above ${report.chosen.threshold}`}
              ) in {languageNames[report.chosen.answer.language]}: “
              {report.chosen.answer.answer.slice(0, 200)}”
              {report.chosen.action ? ` Then: ${report.chosen.action.tool}.` : ''}
            </Notice>
          ) : (
            <Notice tone="warn">
              No approved answer: the model would write one
              {report.similar.some((m) => m.similarity >= report.referenceThreshold)
                ? ', guided by the closest ones below.'
                : '.'}
            </Notice>
          )}
          {report.embeddingError ? (
            <Notice tone="warn">
              Similar questions couldn’t be searched ({report.embeddingError}).
            </Notice>
          ) : null}
          <Candidates label="Exact matches" items={report.exact} />
          <Candidates label="Similar questions" items={report.similar} />
        </>
      ) : null}
    </Panel>
  );
}

function ActionFields({
  value,
  args,
  onTool,
  onArgs,
}: {
  value: AnswerData;
  args: string;
  onTool: (tool: string) => void;
  onArgs: (text: string) => void;
}) {
  const tools = useLoad<{ tools: ToolInfo[] }>('tools');
  const options = (tools.data?.tools ?? []).filter((tool) => tool.available);
  const chosen = options.find((tool) => tool.id === value.action?.tool);
  return (
    <>
      <Select
        label="Action"
        value={value.action?.tool ?? ''}
        options={[
          { id: '', label: 'Choose an action' },
          ...options.map((t) => ({ id: t.id, label: t.title })),
        ]}
        onChange={onTool}
      />
      <Area
        label="Arguments (JSON)"
        hint={chosen ? `Schema: ${JSON.stringify(chosen.parameters)}` : undefined}
        rows={3}
        value={args}
        onChange={(event) => onArgs(event.target.value)}
      />
    </>
  );
}

function Editor({ id, role }: { id: string | null; role: Role }) {
  const router = useRouter();
  const answer = useLoad<AnswerDetails>(id ? `answers/${id}` : null);
  const loaded = answer.data;
  const [edits, setEdits] = useState<AnswerData | null>(null);
  const [argsText, setArgsText] = useState<string | null>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<AnswerDetails['conflicts']>(undefined);
  const [confirm, setConfirm] = useState<
    | { kind: 'delete' }
    | { kind: 'archive' }
    | { kind: 'restore'; version: number; publish: boolean }
    | null
  >(null);
  const value = edits ?? loaded?.data ?? empty;
  const change = (next: Partial<AnswerData>) => setEdits({ ...value, ...next });
  const content = value.content[language];
  const setContent = (next: Partial<NonNullable<typeof content>>) =>
    change({
      content: { ...value.content, [language]: { ...(content ?? emptyContent), ...next } },
    });
  const args = argsText ?? JSON.stringify(value.action?.args ?? {});
  const editable = can(role, 'editor') && loaded?.status !== 'archived';

  /** The data to save, with the action's arguments read from their text. */
  const data = (): AnswerData | string => {
    const filled = Object.fromEntries(
      Object.entries(value.content).filter(([, c]) => c && (c.question || c.answer)),
    );
    let action = value.action;
    if (value.kind === 'action') {
      if (!action?.tool) return 'Choose an action.';
      try {
        action = { tool: action.tool, args: JSON.parse(args) as Record<string, unknown> };
      } catch {
        return 'The arguments are not valid JSON.';
      }
    } else action = null;
    return { ...value, content: filled, action };
  };

  const act = async (
    path: string,
    body: unknown,
    done: string,
    method: 'POST' | 'PUT' | 'DELETE' = 'POST',
  ) => {
    setBusy(true);
    setError(null);
    setConflicts(undefined);
    const result = await studio<AnswerDetails>(path, { method, body });
    setBusy(false);
    if (!result.ok) return setError(problem(result.error as StudioError));
    toast(done);
    if (method === 'DELETE') return router.push('/ai-studio/answers');
    setEdits(null);
    setArgsText(null);
    setConflicts(result.data.conflicts);
    if (!id) router.replace(`/ai-studio/answers?id=${result.data.id}`);
    else answer.set(result.data);
  };

  const save = () => {
    const next = data();
    if (typeof next === 'string') return setError(next);
    void (id && loaded
      ? act(
          `answers/${id}`,
          { revision: loaded.latestVersion, data: next },
          'Saved as a new draft version.',
          'PUT',
        )
      : act('answers', { data: next }, 'Draft created.'));
  };
  const changed = edits !== null || argsText !== null;

  return (
    <>
      <PageHead title={id ? (loaded?.intent ?? 'Approved answer') : 'New approved answer'}>
        <Link href="/ai-studio/answers">All answers</Link>
      </PageHead>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {conflicts?.length ? (
        <Notice tone="warn">
          Published, but these published answers have the same question; the higher priority wins:{' '}
          {conflicts.map((c) => (
            <Link key={c.answerId} href={`/ai-studio/answers?id=${c.answerId}`}>
              {c.question} ({c.priority})
            </Link>
          ))}
        </Notice>
      ) : null}
      {id && !loaded ? (
        <Resource of={answer}>{() => null}</Resource>
      ) : (
        <>
          {loaded ? (
            <p className={styles.meta}>
              <Status value={loaded.status} />
              <span>
                Version {loaded.latestVersion}
                {loaded.publishedVersion
                  ? ` · published version ${loaded.publishedVersion}`
                  : ' · never published'}
              </span>
            </p>
          ) : null}
          <Panel title="Matching">
            <fieldset className={styles.formGrid} disabled={!editable}>
              <Field
                label="Intent"
                hint="Lower-case words joined by dots, such as platform.pricing."
                maxLength={64}
                value={value.intent}
                onChange={(event) => change({ intent: event.target.value })}
              />
              <Field
                label="Category"
                maxLength={40}
                value={value.category}
                onChange={(event) => change({ category: event.target.value })}
              />
              <Field
                label="Tags (comma separated)"
                key={`tags-${loaded?.latestVersion ?? 0}`}
                defaultValue={value.tags.join(', ')}
                onBlur={(event) => change({ tags: list(event.target.value).slice(0, 10) })}
              />
              <Field
                label="Priority (0–100)"
                type="number"
                min={0}
                max={100}
                value={String(value.priority)}
                onChange={(event) => change({ priority: Number(event.target.value) })}
              />
              <Select
                label="Matches"
                value={value.mode}
                options={(['exact', 'semantic', 'reference'] as const).map((m) => ({
                  id: m,
                  label: modeLabels[m],
                }))}
                onChange={(mode) => change({ mode })}
              />
              {value.mode === 'semantic' ? (
                <Field
                  label="Own similarity threshold"
                  hint="Empty uses the configured one."
                  type="number"
                  step="0.01"
                  min={0.5}
                  max={0.999}
                  value={value.threshold === null ? '' : String(value.threshold)}
                  onChange={(event) =>
                    change({
                      threshold: event.target.value === '' ? null : Number(event.target.value),
                    })
                  }
                />
              ) : null}
              <Field
                label="From (optional)"
                type="date"
                value={value.effectiveFrom ?? ''}
                onChange={(event) => change({ effectiveFrom: event.target.value || null })}
              />
              <Field
                label="Until (optional)"
                type="date"
                value={value.effectiveTo ?? ''}
                onChange={(event) => change({ effectiveTo: event.target.value || null })}
              />
              <Select
                label="Answer with"
                value={value.kind}
                options={[
                  { id: 'text', label: 'Text' },
                  { id: 'action', label: 'Text and an action' },
                ]}
                onChange={(kind) => change({ kind })}
              />
              {value.kind === 'action' ? (
                <ActionFields
                  value={value}
                  args={args}
                  onTool={(tool) => change({ action: tool ? { tool, args: {} } : null })}
                  onArgs={setArgsText}
                />
              ) : null}
            </fieldset>
          </Panel>
          <Panel title="Question and answer">
            <Tabs
              label="Language"
              value={language}
              onChange={setLanguage}
              tabs={languages.map((l) => ({
                id: l,
                label: value.content[l] ? languageNames[l] : `${languageNames[l]} +`,
              }))}
            />
            {content ? (
              <fieldset className={styles.form} disabled={!editable} lang={language}>
                <Field
                  label="Question"
                  maxLength={500}
                  value={content.question}
                  onChange={(event) => setContent({ question: event.target.value })}
                />
                <Area
                  label="Other wordings, one per line"
                  key={`alt-${language}-${loaded?.latestVersion ?? 0}`}
                  rows={3}
                  defaultValue={content.alternatives.join('\n')}
                  onBlur={(event) =>
                    setContent({ alternatives: list(event.target.value, /\n/).slice(0, 20) })
                  }
                />
                <Area
                  label="Answer"
                  maxLength={8000}
                  rows={6}
                  value={content.answer}
                  onChange={(event) => setContent({ answer: event.target.value })}
                />
              </fieldset>
            ) : (
              <p className={styles.muted}>
                No {languageNames[language]} version.{' '}
                {editable ? <Button onClick={() => setContent({})}>Add it</Button> : null}
              </p>
            )}
            <div className={styles.actions}>
              {editable ? (
                <Button kind="primary" disabled={busy || (Boolean(id) && !changed)} onClick={save}>
                  Save draft
                </Button>
              ) : null}
              {loaded && editable ? (
                <Button
                  disabled={busy || changed || loaded.status !== 'draft'}
                  onClick={() => void act(`answers/${id}/submit`, {}, 'Sent for review.')}
                >
                  Submit for review
                </Button>
              ) : null}
              {loaded && can(role, 'admin') && loaded.status !== 'archived' ? (
                <Button
                  kind="primary"
                  disabled={busy || changed || loaded.publishedVersion === loaded.latestVersion}
                  onClick={() =>
                    void act(
                      `answers/${id}/publish`,
                      { version: loaded.latestVersion },
                      'Published.',
                    )
                  }
                >
                  Publish
                </Button>
              ) : null}
              {loaded && can(role, 'admin') ? (
                loaded.status === 'archived' ? (
                  <Button onClick={() => void act(`answers/${id}/unarchive`, {}, 'Restored.')}>
                    Unarchive
                  </Button>
                ) : (
                  <Button onClick={() => setConfirm({ kind: 'archive' })}>Archive</Button>
                )
              ) : null}
              {loaded && can(role, 'admin') ? (
                <Button kind="danger" onClick={() => setConfirm({ kind: 'delete' })}>
                  Delete
                </Button>
              ) : null}
            </div>
          </Panel>
          {loaded ? (
            <Panel title="Versions">
              <Table
                label="Versions"
                rows={loaded.versions}
                keyOf={(v) => String(v.version)}
                empty="No versions."
                columns={[
                  { name: 'Version', cell: (v) => v.version },
                  { name: 'Note', cell: (v) => v.note, wide: true },
                  { name: 'Saved', cell: (v) => date(v.createdAt) },
                  { name: 'Published', cell: (v) => date(v.publishedAt) },
                  {
                    name: 'Actions',
                    cell: (v) =>
                      editable && v.version !== loaded.latestVersion ? (
                        <span className={styles.actions}>
                          <Button
                            onClick={() =>
                              setConfirm({ kind: 'restore', version: v.version, publish: false })
                            }
                          >
                            Restore as draft
                          </Button>
                          {can(role, 'admin') ? (
                            <Button
                              onClick={() =>
                                setConfirm({ kind: 'restore', version: v.version, publish: true })
                              }
                            >
                              Restore and publish
                            </Button>
                          ) : null}
                        </span>
                      ) : (
                        '—'
                      ),
                  },
                ]}
              />
            </Panel>
          ) : null}
        </>
      )}
      <Confirm
        open={confirm !== null}
        title={
          confirm?.kind === 'delete'
            ? 'Delete this answer?'
            : confirm?.kind === 'archive'
              ? 'Archive this answer?'
              : `Restore version ${confirm?.kind === 'restore' ? confirm.version : ''}?`
        }
        action={
          confirm?.kind === 'delete'
            ? 'Delete'
            : confirm?.kind === 'archive'
              ? 'Archive'
              : 'Restore'
        }
        danger={confirm?.kind === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm || !id) return;
          if (confirm.kind === 'delete') void act(`answers/${id}`, undefined, 'Deleted.', 'DELETE');
          else if (confirm.kind === 'archive') void act(`answers/${id}/archive`, {}, 'Archived.');
          else {
            void act(
              `answers/${id}/restore`,
              { version: confirm.version, publish: confirm.publish },
              confirm.publish ? 'Restored and published.' : 'Restored as a draft.',
            );
          }
        }}
      >
        <p>
          {confirm?.kind === 'delete'
            ? 'The answer and its versions are removed for good.'
            : confirm?.kind === 'archive'
              ? 'It stops being used. You can bring it back later.'
              : confirm?.kind === 'restore' && confirm.publish
                ? 'It is used at once.'
                : 'A new draft copies that version; the published one stays.'}
        </p>
      </Confirm>
    </>
  );
}

function List({ role }: { role: Role }) {
  const [status, setStatus] = useState('all');
  const answers = useLoad<{ answers: AnswerSummary[] }>(
    `answers${status === 'all' ? '' : `?status=${status}`}`,
  );
  return (
    <>
      <PageHead
        title="Answer Management"
        text="Reviewed answers to known questions, in English, Armenian and Russian."
      >
        {can(role, 'editor') ? (
          <Link className={styles.newLink} href="/ai-studio/answers?new=1">
            New answer
          </Link>
        ) : null}
      </PageHead>
      <Panel>
        <div className={styles.filters}>
          <Select
            label="Status"
            value={status}
            options={['all', 'draft', 'review', 'published', 'archived']}
            onChange={setStatus}
          />
        </div>
        <Resource of={answers}>
          {(data) => (
            <Table
              label="Approved answers"
              rows={data.answers}
              keyOf={(a) => a.id}
              empty="No approved answers yet."
              columns={[
                {
                  name: 'Question',
                  wide: true,
                  cell: (a) => <Link href={`/ai-studio/answers?id=${a.id}`}>{a.question}</Link>,
                },
                { name: 'Intent', cell: (a) => a.intent },
                { name: 'Matches', cell: (a) => a.mode },
                {
                  name: 'Kind',
                  cell: (a) => (a.kind === 'action' ? <Tag tone="blue">action</Tag> : 'text'),
                },
                { name: 'Priority', cell: (a) => a.priority },
                { name: 'Status', cell: (a) => <Status value={a.status} /> },
                { name: 'Updated', cell: (a) => date(a.updatedAt) },
              ]}
            />
          )}
        </Resource>
      </Panel>
      {can(role, 'editor') ? <Match /> : null}
    </>
  );
}

export function Answers() {
  const { role } = useStudio();
  const params = useSearchParams();
  const id = params.get('id');
  if (id) return <Editor key={id} id={id} role={role} />;
  if (params.get('new') && can(role, 'editor')) return <Editor key="new" id={null} role={role} />;
  return <List role={role} />;
}
