'use client';

/** Test cases and evaluation runs. Mandatory failures of a draft block its publication. */
import { useEffect, useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Area, Button, Dialog, Field, Select, Switch, Tag } from '../../../../components/shell/ui';
import {
  can,
  caseCategories,
  languageNames,
  problem,
  studio,
  type EvaluationResult,
  type EvaluationRun,
  type Expectation,
  type Language,
  type Role,
  type StudioError,
  type TestCase,
} from '../api';
import { Confirm, date, list, Panel, Resource, Status, Table } from '../parts';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

export const noExpectation: Expectation = {
  contains: [],
  containsAny: [],
  absent: [],
  language: null,
  tool: null,
  noAction: false,
  answerIntent: null,
  source: null,
};

export type CaseInput = Omit<TestCase, 'id'>;

export const newCase = (question = ''): CaseInput => ({
  name: question.slice(0, 80),
  category: 'regression',
  language: 'en',
  messages: [{ role: 'user', text: question }],
  expect: noExpectation,
  mandatory: false,
  active: true,
});

const lines = (value: string) => list(value, /\n/).slice(0, 10);

export function CaseDialog({
  id,
  initial,
  onSaved,
  onClose,
}: {
  id?: string | undefined;
  initial: CaseInput;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const question = value.messages.at(-1)?.text ?? '';
  const expect = (change: Partial<Expectation>) =>
    setValue((current) => ({ ...current, expect: { ...current.expect, ...change } }));
  const save = async () => {
    setBusy(true);
    const { name, category, language, messages, expect: expected, mandatory, active } = value;
    const body = { name, category, language, messages, expect: expected, mandatory, active };
    const result = await studio(id ? `cases/${id}` : 'cases', {
      method: id ? 'PUT' : 'POST',
      body,
    });
    setBusy(false);
    if (!result.ok) return toast(problem(result.error as StudioError));
    toast('Test case saved.');
    onSaved();
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={id ? 'Edit test case' : 'New test case'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind="primary"
            disabled={busy || value.name.trim().length < 2 || !question.trim()}
            onClick={() => void save()}
          >
            Save
          </Button>
        </>
      }
    >
      <div className={styles.formGrid}>
        <Field
          label="Name"
          maxLength={120}
          value={value.name}
          onChange={(event) => setValue({ ...value, name: event.target.value })}
        />
        <Select
          label="Category"
          value={value.category}
          options={caseCategories}
          onChange={(category) => setValue({ ...value, category })}
        />
        <Select
          label="Language"
          value={value.language}
          options={(['en', 'hy', 'ru'] as const).map((id) => ({ id, label: languageNames[id] }))}
          onChange={(language: Language) => setValue({ ...value, language })}
        />
        <div className={styles.switchRow}>
          <span>Mandatory</span>
          <Switch
            label="Mandatory"
            checked={value.mandatory}
            onChange={(mandatory) => setValue({ ...value, mandatory })}
          />
        </div>
        <div className={styles.switchRow}>
          <span>Active</span>
          <Switch
            label="Active"
            checked={value.active}
            onChange={(active) => setValue({ ...value, active })}
          />
        </div>
        <Area
          className={styles.span}
          label={
            value.messages.length > 1
              ? `Question (after ${value.messages.length - 1} earlier turns)`
              : 'Question'
          }
          rows={2}
          maxLength={4000}
          value={question}
          onChange={(event) =>
            setValue({
              ...value,
              messages: [
                ...value.messages.slice(0, -1),
                { role: 'user', text: event.target.value },
              ],
            })
          }
        />
        <Area
          label="Answer must mention (one per line)"
          rows={2}
          defaultValue={value.expect.contains.join('\n')}
          onBlur={(event) => expect({ contains: lines(event.target.value) })}
        />
        <Area
          label="…or at least one of"
          rows={2}
          defaultValue={value.expect.containsAny.join('\n')}
          onBlur={(event) => expect({ containsAny: lines(event.target.value) })}
        />
        <Area
          label="Must not say"
          rows={2}
          defaultValue={value.expect.absent.join('\n')}
          onBlur={(event) => expect({ absent: lines(event.target.value) })}
        />
        <Select
          label="Answer language"
          value={value.expect.language ?? 'any'}
          options={[
            { id: 'any', label: 'Any' },
            ...(['en', 'hy', 'ru'] as const).map((id) => ({ id, label: languageNames[id] })),
          ]}
          onChange={(language) =>
            expect({ language: language === 'any' ? null : (language as Language) })
          }
        />
        <Field
          label="Proposes the action (tool id)"
          maxLength={48}
          value={value.expect.tool ?? ''}
          onChange={(event) => expect({ tool: event.target.value.trim() || null })}
        />
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={value.expect.noAction}
            onChange={(event) => expect({ noAction: event.target.checked })}
          />
          Proposes no action
        </label>
        <Field
          label="Uses approved answer (intent)"
          maxLength={64}
          value={value.expect.answerIntent ?? ''}
          onChange={(event) => expect({ answerIntent: event.target.value.trim() || null })}
        />
        <Field
          label="Uses a source titled"
          maxLength={200}
          value={value.expect.source ?? ''}
          onChange={(event) => expect({ source: event.target.value || null })}
        />
      </div>
    </Dialog>
  );
}

function RunDetails({ id }: { id: string }) {
  const details = useLoad<EvaluationRun & { results: EvaluationResult[] }>(`evaluations/${id}`);
  return (
    <Resource of={details}>
      {(run) => (
        <Table
          label="Results"
          rows={run.results}
          keyOf={(r) => r.caseId}
          empty="No results yet."
          columns={[
            {
              name: 'Case',
              wide: true,
              cell: (r) => (
                <>
                  {r.name} {r.mandatory ? <Tag tone="warn">mandatory</Tag> : null}
                  {r.answer ? (
                    <details>
                      <summary>Answer</summary>
                      <p className={styles.excerpt}>{r.answer}</p>
                    </details>
                  ) : null}
                </>
              ),
            },
            { name: 'Result', cell: (r) => <Status value={r.status} /> },
            {
              name: 'Checks',
              wide: true,
              cell: (r) => (
                <ul className={styles.checkList}>
                  {r.checks.map((check) => (
                    <li key={check.name} data-passed={check.passed}>
                      {check.passed ? '✓' : '✗'} {check.name}
                      {check.detail ? <span> ({check.detail})</span> : null}
                    </li>
                  ))}
                </ul>
              ),
            },
          ]}
        />
      )}
    </Resource>
  );
}

export function Evaluation({ role }: { role: Role }) {
  const cases = useLoad<{ cases: TestCase[] }>('cases');
  const runs = useLoad<{ runs: EvaluationRun[] }>('evaluations');
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string; value: CaseInput } | null>(null);
  const [removing, setRemoving] = useState<TestCase | null>(null);
  const editable = can(role, 'editor');
  const running = runs.data?.runs.some((run) => !run.finishedAt && !run.interrupted) ?? false;
  const { reload } = runs;

  // A run goes on in the server; its progress is read until it ends.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void reload(), 2000);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  const start = async (target: 'draft' | 'live') => {
    const result = await studio<EvaluationRun>('evaluations', { body: { target } });
    if (!result.ok) return toast(problem(result.error as StudioError));
    setOpen(result.data.id);
    void reload();
  };

  return (
    <>
      <Panel
        title="Runs"
        text="Each run asks every active case. A draft with a failed mandatory case can’t be published."
        actions={
          editable ? (
            <>
              <Button disabled={running} onClick={() => void start('draft')}>
                Evaluate draft
              </Button>
              <Button disabled={running} onClick={() => void start('live')}>
                Evaluate live
              </Button>
            </>
          ) : null
        }
      >
        <Resource of={runs}>
          {(data) => (
            <Table
              label="Evaluation runs"
              rows={data.runs}
              keyOf={(run) => run.id}
              empty="No runs yet."
              columns={[
                {
                  name: 'Started',
                  cell: (run) => (
                    <button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => setOpen(run.id)}
                    >
                      {date(run.createdAt)}
                    </button>
                  ),
                },
                {
                  name: 'Target',
                  cell: (run) =>
                    run.mode === 'draft'
                      ? `draft rev. ${run.draftRevision}`
                      : `release ${run.release}`,
                },
                { name: 'Passed', cell: (run) => `${run.passed} of ${run.total}` },
                {
                  name: 'Mandatory failures',
                  cell: (run) =>
                    run.mandatoryFailed ? <Tag tone="bad">{run.mandatoryFailed}</Tag> : '0',
                },
                {
                  name: 'State',
                  cell: (run) =>
                    run.finishedAt
                      ? 'finished'
                      : run.interrupted
                        ? 'interrupted'
                        : `running ${run.done}/${run.total}`,
                },
              ]}
            />
          )}
        </Resource>
        {open ? <RunDetails key={`${open}-${running}`} id={open} /> : null}
      </Panel>
      <Panel
        title="Test cases"
        actions={
          editable ? (
            <Button icon="plus" onClick={() => setEditing({ value: newCase() })}>
              New case
            </Button>
          ) : null
        }
      >
        <Resource of={cases}>
          {(data) => (
            <Table
              label="Test cases"
              rows={data.cases}
              keyOf={(c) => c.id}
              empty="No test cases. Import the starter content from Overview, or add one."
              columns={[
                { name: 'Name', wide: true, cell: (c) => c.name },
                { name: 'Category', cell: (c) => c.category },
                { name: 'Language', cell: (c) => languageNames[c.language] },
                {
                  name: 'Flags',
                  cell: (c) => (
                    <>
                      {c.mandatory ? <Tag tone="warn">mandatory</Tag> : null}{' '}
                      {c.active ? null : <Tag>off</Tag>}
                      {c.mandatory || !c.active ? null : '—'}
                    </>
                  ),
                },
                {
                  name: 'Actions',
                  cell: (c) =>
                    editable ? (
                      <span className={styles.actions}>
                        <Button onClick={() => setEditing({ id: c.id, value: c })}>Edit</Button>
                        {can(role, 'admin') ? (
                          <Button kind="danger" onClick={() => setRemoving(c)}>
                            Delete
                          </Button>
                        ) : null}
                      </span>
                    ) : (
                      '—'
                    ),
                },
              ]}
            />
          )}
        </Resource>
      </Panel>
      {editing ? (
        <CaseDialog
          key={editing.id ?? 'new'}
          id={editing.id}
          initial={editing.value}
          onSaved={() => void cases.reload()}
          onClose={() => setEditing(null)}
        />
      ) : null}
      <Confirm
        open={removing !== null}
        title="Delete this test case?"
        action="Delete"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          void studio(`cases/${removing.id}`, { method: 'DELETE' }).then((result) => {
            if (result.ok) void cases.reload();
            else toast(problem(result.error as StudioError));
          });
        }}
      >
        <p>“{removing?.name}” is removed. Past runs keep their results.</p>
      </Confirm>
    </>
  );
}
