'use client';

/**
 * The actions the assistant may propose. The list is fixed in code; an administrator can turn
 * one off, narrow who may use it, or make it ask first. Consequential ones always ask.
 */
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import {
  Area,
  Button,
  Dialog,
  PageHead,
  Select,
  Switch,
  Tag,
} from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type StudioError,
  type ToolHistoryEntry,
  type ToolInfo,
} from '../api';
import { exampleArgs } from '../format';
import { date, Notice, Panel, Resource, Status, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad, type Loaded } from '../use-load';
import styles from '../ai-studio.module.css';

type Page = { id: string; title: string; sample?: true; audience?: ToolInfo['audience'] };
type Tools = { canEdit: boolean; tools: ToolInfo[]; pages: Page[] };

const audiences = [
  { id: 'everyone', label: 'Everyone' },
  { id: 'office', label: 'Office accounts' },
  { id: 'studio', label: 'Studio members' },
] as const;

const refusals: Record<string, string> = {
  UNKNOWN: 'There is no such tool.',
  UNAVAILABLE: 'Meduzellar can’t do this yet.',
  DISABLED: 'The tool is turned off.',
  FORBIDDEN: 'Your account isn’t in its audience.',
  INVALID: 'The arguments don’t fit its schema.',
};

function TestDialog({ tool, onClose }: { tool: ToolInfo; onClose: () => void }) {
  const [text, setText] = useState(() => exampleArgs(tool.parameters));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async () => {
    let args: unknown;
    try {
      args = JSON.parse(text);
    } catch {
      return setResult({ ok: false, text: 'The arguments are not valid JSON.' });
    }
    const answer = await studio<{
      allowed: boolean;
      confirm?: boolean;
      args?: Record<string, unknown>;
      reason?: string;
    }>(`tools/${tool.id}/test`, { body: { args } });
    if (!answer.ok) return setResult({ ok: false, text: problem(answer.error as StudioError) });
    const { allowed, confirm, reason } = answer.data;
    setResult(
      allowed
        ? {
            ok: true,
            text: `Allowed. In a conversation it would ${confirm ? 'ask first' : 'run at once'}, with ${JSON.stringify(answer.data.args)}.`,
          }
        : { ok: false, text: refusals[reason ?? ''] ?? 'Refused.' },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Test: ${tool.title}`}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button kind="primary" onClick={() => void run()}>
            Check
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <p className={styles.muted}>
          A dry run: the arguments are checked as your own account. Nothing is performed or
          recorded.
        </p>
        <Area
          label="Arguments (JSON)"
          rows={5}
          spellCheck={false}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setResult(null);
          }}
        />
        {result ? <Notice tone={result.ok ? 'info' : 'warn'}>{result.text}</Notice> : null}
      </div>
    </Dialog>
  );
}

function ToolCard({
  tool,
  editable,
  testable,
  list,
  onSchema,
  onTest,
}: {
  tool: ToolInfo;
  editable: boolean;
  testable: boolean;
  list: Loaded<Tools>;
  onSchema: () => void;
  onTest: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const set = async (change: Partial<Pick<ToolInfo, 'enabled' | 'audience' | 'confirm'>>) => {
    setBusy(true);
    const result = await studio(`tools/${tool.id}`, { method: 'PUT', body: change });
    if (result.ok) {
      toast('Saved. It applies to the next message.');
      await list.reload();
    } else toast(problem(result.error as StudioError));
    setBusy(false);
  };
  const recent = Object.entries(tool.recent);
  return (
    <li data-off={!tool.enabled || undefined}>
      <div>
        <h3>{tool.title}</h3>
        <Tag tone={tool.risk === 'consequential' ? 'warn' : 'plain'}>
          {tool.risk === 'consequential' ? 'consequential' : 'low risk'}
        </Tag>
        {tool.available ? null : <Tag>not available yet</Tag>}
        {tool.sample ? <Tag>shows sample data</Tag> : null}
        <p className={styles.clamp}>
          <code>{tool.id}</code> · {tool.description}
        </p>
        <p className={styles.muted}>
          Last 30 days:{' '}
          {recent.length ? recent.map(([status, n]) => `${n} ${status}`).join(', ') : 'not used'}
        </p>
      </div>
      <div className={styles.toolControls}>
        <label className={styles.inlineSwitch}>
          <span>Enabled</span>
          <Switch
            label={`Enable ${tool.title}`}
            checked={tool.enabled}
            disabled={!editable || busy || !tool.available}
            onChange={(enabled) => void set({ enabled })}
          />
        </label>
        <label className={styles.inlineSwitch}>
          <span>Asks first</span>
          <Switch
            label={`Ask before ${tool.title}`}
            checked={tool.confirm}
            disabled={!editable || busy || !tool.available || tool.risk === 'consequential'}
            onChange={(confirm) => void set({ confirm })}
          />
        </label>
        <Select
          quiet
          label={`Who may use ${tool.title}`}
          value={tool.audience}
          options={audiences}
          disabled={!editable || busy || !tool.available}
          onChange={(audience) => void set({ audience })}
        />
        <Button onClick={onSchema}>Schema</Button>
        {testable ? <Button onClick={onTest}>Test</Button> : null}
      </div>
    </li>
  );
}

function History() {
  const history = useLoad<{ actions: ToolHistoryEntry[] }>('tools-history');
  return (
    <Panel
      title="Action history"
      text="The last 100 proposals. People are shown as a keyed reference, not by account, and message text is never kept."
      actions={<Button onClick={() => void history.reload()}>Refresh</Button>}
    >
      <Resource of={history}>
        {(data) => (
          <Table
            label="Action history"
            rows={data.actions}
            keyOf={(a) => a.id}
            empty="No actions yet."
            columns={[
              { name: 'When', cell: (a) => date(a.createdAt) },
              { name: 'Tool', cell: (a) => a.tool },
              { name: 'Status', cell: (a) => <Status value={a.status} /> },
              { name: 'From', cell: (a) => a.source },
              { name: 'Person', cell: (a) => <code>{a.userRef}</code> },
              {
                name: 'Details',
                wide: true,
                cell: (a) => {
                  const summary = (a.summary ?? {}) as {
                    page?: string;
                    theme?: string;
                    fields?: string[];
                  };
                  return (
                    [summary.page ?? summary.theme ?? summary.fields?.join(', '), a.errorCode]
                      .filter(Boolean)
                      .join(' · ') || '—'
                  );
                },
              },
            ]}
          />
        )}
      </Resource>
    </Panel>
  );
}

export function Tools() {
  const { role } = useStudio();
  const list = useLoad<Tools>('tools');
  const [schema, setSchema] = useState<ToolInfo | null>(null);
  const [testing, setTesting] = useState<ToolInfo | null>(null);
  return (
    <>
      <PageHead
        title="Tools & Actions"
        text="What the assistant can do for a person. Each action is checked on the server before the app performs it."
      />
      <Resource of={list}>
        {(data) => (
          <>
            <Panel title="Tools">
              <ul className={styles.cards} aria-label="Tools">
                {data.tools.map((tool) => (
                  <ToolCard
                    key={tool.id}
                    tool={tool}
                    editable={data.canEdit}
                    testable={can(role, 'editor')}
                    list={list}
                    onSchema={() => setSchema(tool)}
                    onTest={() => setTesting(tool)}
                  />
                ))}
              </ul>
            </Panel>
            <Panel
              title="Pages it can open"
              text="The assistant opens a page only by its identifier in this list; it cannot make up an address."
            >
              <Table
                label="Pages"
                rows={data.pages}
                keyOf={(page) => page.id}
                empty="No pages."
                columns={[
                  { name: 'Page', wide: true, cell: (page) => page.title },
                  { name: 'Identifier', cell: (page) => <code>{page.id}</code> },
                  {
                    name: 'Notes',
                    cell: (page) =>
                      [
                        page.sample ? 'sample data' : '',
                        page.audience === 'office' ? 'office accounts' : '',
                        page.audience === 'studio' ? 'studio members' : '',
                      ]
                        .filter(Boolean)
                        .join(', ') || '—',
                  },
                ]}
              />
            </Panel>
          </>
        )}
      </Resource>
      {can(role, 'admin') ? <History /> : null}
      <Dialog
        open={schema !== null}
        onClose={() => setSchema(null)}
        title={schema ? `${schema.title}: schema` : 'Schema'}
        wide
      >
        <p className={styles.muted}>{schema?.description}</p>
        <p className={styles.muted}>Result: {schema?.output}</p>
        <pre className={styles.code}>{JSON.stringify(schema?.parameters, null, 2)}</pre>
      </Dialog>
      {testing ? (
        <TestDialog key={testing.id} tool={testing} onClose={() => setTesting(null)} />
      ) : null}
    </>
  );
}
