'use client';

/**
 * The configuration's working copy, shared by the sections that edit it, so unsaved changes
 * survive moving between them. Saving and publishing go through the server's checks; only a
 * published release changes what people get.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { toast } from '../../../components/shell/toast';
import { Button, Dialog, Tag } from '../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  type ConfigState,
  type Finding,
  type ReleaseConfig,
  type Role,
  type StudioError,
} from './api';
import { Confirm, Notice } from './parts';
import { useLoad, type Loaded } from './use-load';
import styles from './ai-studio.module.css';

type Draft = {
  state: Loaded<ConfigState>;
  /** The working copy with unsaved edits, once loaded. */
  config: ReleaseConfig | undefined;
  dirty: boolean;
  busy: boolean;
  findings: Finding[];
  edit: (change: (config: ReleaseConfig) => ReleaseConfig) => void;
  want: () => void;
  save: () => Promise<void>;
  submit: () => Promise<void>;
  discard: () => Promise<void>;
  publish: (note: string) => Promise<void>;
};

const Context = createContext<Draft | null>(null);

export function DraftProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState(false);
  const state = useLoad<ConfigState>(wanted ? 'config' : null);
  const [edits, setEdits] = useState<{ base: number; config: ReleaseConfig } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Finding[] | null>(null);
  const server = state.data;
  const dirty =
    edits !== null &&
    server !== undefined &&
    JSON.stringify(edits.config) !== JSON.stringify(server.draft.config);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const { reload } = state;
  const run = useCallback(
    async (path: string, body: unknown, method: 'POST' | 'PUT', done: string) => {
      setBusy(true);
      setRefused(null);
      const result = await studio(path, { method, body });
      if (result.ok) {
        setEdits(null);
        await reload();
        toast(done);
      } else {
        const error = result.error as StudioError;
        setRefused(error.details?.findings ?? null);
        toast(problem(error));
      }
      setBusy(false);
    },
    [reload],
  );

  const value = useMemo<Draft>(() => {
    const revision = server?.draft.revision ?? 0;
    return {
      state,
      config: edits?.config ?? server?.draft.config,
      dirty,
      busy,
      findings: refused ?? server?.findings ?? [],
      want: () => setWanted(true),
      edit: (change) =>
        setEdits((current) => {
          const config = current?.config ?? server?.draft.config;
          return config ? { base: current?.base ?? revision, config: change(config) } : current;
        }),
      save: async () => {
        if (edits) {
          await run(
            'config/draft',
            { revision: edits.base, config: edits.config },
            'PUT',
            'Draft saved. Publish it to change the assistant.',
          );
        }
      },
      submit: () => run('config/submit', { revision }, 'POST', 'Sent for review.'),
      discard: async () => {
        setEdits(null);
        await run('config/discard', { revision }, 'POST', 'The draft matches the live version.');
      },
      publish: (note) => run('config/publish', { revision, note }, 'POST', 'Published.'),
    };
  }, [state, server, edits, dirty, busy, refused, run]);

  return <Context value={value}>{children}</Context>;
}

export function useDraft(): Draft {
  const draft = useContext(Context);
  if (!draft) throw new Error('useDraft needs DraftProvider');
  const { want } = draft;
  useEffect(() => want(), [want]);
  return draft;
}

export function Findings({ findings }: { findings: Finding[] }) {
  if (!findings.length) return null;
  return (
    <ul className={styles.findings} aria-label="Publication checks">
      {findings.map((finding, index) => (
        <li key={`${finding.code}-${finding.path}-${index}`}>
          <Tag tone={finding.severity === 'error' ? 'bad' : 'warn'}>{finding.severity}</Tag>
          <span>{finding.message}</span>
        </li>
      ))}
    </ul>
  );
}

/** Where the draft stands, and what can be done with it. */
export function DraftBar({ role }: { role: Role }) {
  const draft = useDraft();
  const [asking, setAsking] = useState<'publish' | 'discard' | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const server = draft.state.data;
  if (!server || !draft.config) return null;
  const changes = server.changes.length;
  const blocked = draft.findings.some((finding) => finding.severity === 'error');
  const publishable = server.live.release === 0 || changes > 0;
  const showPreview = async () => {
    const result = await studio<{ instruction: string; findings: Finding[] }>('config/preview', {
      body: { config: draft.config },
    });
    if (result.ok) setPreview(result.data.instruction);
    else toast(problem(result.error as StudioError));
  };
  return (
    <div className={styles.draftBar}>
      <p role="status">
        <strong>
          {server.live.release ? `Live: release ${server.live.release}` : 'Live: built-in settings'}
        </strong>
        {' · '}
        {draft.dirty
          ? 'Unsaved changes'
          : changes
            ? `Draft has ${changes} ${changes === 1 ? 'change' : 'changes'}`
            : 'Draft matches the live version'}
        {server.draft.status === 'review' && !draft.dirty ? ' · In review' : ''}
      </p>
      <div className={styles.actions}>
        {can(role, 'editor') ? (
          <>
            <Button onClick={() => void showPreview()}>Preview instruction</Button>
            <Button
              kind="primary"
              disabled={!draft.dirty || draft.busy}
              onClick={() => void draft.save()}
            >
              Save draft
            </Button>
            <Button
              disabled={draft.dirty || draft.busy || !changes || server.draft.status === 'review'}
              onClick={() => void draft.submit()}
            >
              Submit for review
            </Button>
            <Button
              kind="quiet"
              disabled={draft.busy || (!draft.dirty && !changes)}
              onClick={() => setAsking('discard')}
            >
              Discard
            </Button>
          </>
        ) : null}
        {can(role, 'admin') ? (
          <Button
            kind="primary"
            disabled={draft.dirty || draft.busy || blocked || !publishable}
            onClick={() => setAsking('publish')}
          >
            Publish
          </Button>
        ) : null}
      </div>
      <Findings findings={draft.findings} />
      {draft.state.error ? <Notice tone="warn">{draft.state.error}</Notice> : null}
      <Confirm
        open={asking === 'publish'}
        title="Publish this configuration?"
        action="Publish"
        note
        onClose={() => setAsking(null)}
        onConfirm={(note) => void draft.publish(note)}
      >
        <p>Everyone’s answers use it from the next message. You can roll back at any time.</p>
      </Confirm>
      <Confirm
        open={asking === 'discard'}
        title="Discard the draft?"
        action="Discard"
        danger
        onClose={() => setAsking(null)}
        onConfirm={() => void draft.discard()}
      >
        <p>The draft becomes the live configuration again. Published releases are kept.</p>
      </Confirm>
      <Dialog
        open={preview !== null}
        onClose={() => setPreview(null)}
        title="Instruction preview"
        wide
      >
        <p className={styles.muted}>
          What the model is told before every conversation, without knowledge or examples. It is
          never shown to people using the assistant.
        </p>
        <pre className={styles.code}>{preview}</pre>
      </Dialog>
    </div>
  );
}
