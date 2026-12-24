'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import {
  Area,
  Button,
  Dialog,
  Field,
  PageHead,
  Select,
  Tag,
} from '../../../../components/shell/ui';
import {
  can,
  problem,
  studio,
  uploadDocument,
  type DocumentDetails,
  type DocumentFields,
  type DocumentSummary,
  type FeatureStatus,
  type Role,
  type StudioError,
} from '../api';
import { plural } from '../format';
import { Confirm, date, list, Notice, Panel, Resource, Status, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

const statuses: FeatureStatus[] = ['available', 'beta', 'development', 'planned', 'unavailable'];
const statusLabels: Record<FeatureStatus, string> = {
  available: 'Available',
  beta: 'Beta',
  development: 'In development',
  planned: 'Planned',
  unavailable: 'Unavailable',
};
const languageOptions = [
  { id: 'en', label: 'English' },
  { id: 'hy', label: 'Armenian' },
  { id: 'ru', label: 'Russian' },
  { id: 'mixed', label: 'Several languages' },
] as const;
const visibilityOptions = [
  { id: 'members', label: 'Members (the assistant may use it)' },
  { id: 'internal', label: 'Internal (studio only)' },
] as const;
const sourceTypes = ['article', 'faq', 'product', 'feature', 'company', 'support', 'policy'];

const empty: DocumentFields & { content: string } = {
  title: '',
  category: 'platform',
  tags: [],
  language: 'en',
  visibility: 'members',
  featureStatus: null,
  sourceType: 'article',
  content: '',
};

/** The fields a new article, an edit and an upload share. */
function Fields({
  value,
  onChange,
}: {
  value: DocumentFields;
  onChange: (change: Partial<DocumentFields>) => void;
}) {
  return (
    <>
      <Field
        label="Title"
        maxLength={200}
        value={value.title}
        onChange={(event) => onChange({ title: event.target.value })}
      />
      <Field
        label="Category"
        maxLength={40}
        value={value.category}
        onChange={(event) => onChange({ category: event.target.value })}
      />
      <Field
        label="Tags (comma separated)"
        maxLength={310}
        defaultValue={value.tags.join(', ')}
        onBlur={(event) => onChange({ tags: list(event.target.value).slice(0, 10) })}
      />
      <Select
        label="Language"
        value={value.language}
        options={languageOptions}
        onChange={(language) => onChange({ language })}
      />
      <Select
        label="Who may see it"
        value={value.visibility}
        options={visibilityOptions}
        onChange={(visibility) => onChange({ visibility })}
      />
      <Select
        label="Feature status"
        value={value.featureStatus ?? 'none'}
        options={[
          { id: 'none', label: 'Not about a feature' },
          ...statuses.map((id) => ({ id, label: statusLabels[id] })),
        ]}
        onChange={(status) =>
          onChange({ featureStatus: status === 'none' ? null : (status as FeatureStatus) })
        }
      />
    </>
  );
}

function Upload({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<DocumentFields>({ ...empty, sourceType: 'upload' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const query = new URLSearchParams({
      name: file.name.slice(0, 200),
      title: fields.title.trim(),
      category: fields.category.trim(),
      tags: fields.tags.join(','),
      language: fields.language,
      visibility: fields.visibility,
      ...(fields.featureStatus ? { featureStatus: fields.featureStatus } : {}),
    });
    const result = await uploadDocument(query, file);
    setBusy(false);
    if (result.ok) {
      toast('Uploaded as a draft. Review the text, then publish.');
      router.push(`/ai-studio/knowledge?id=${result.data.id}`);
      onClose();
    } else setError(problem(result.error as StudioError));
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Upload a file"
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind="primary"
            disabled={busy || !file || fields.title.trim().length < 2 || !fields.category.trim()}
            onClick={() => void send()}
          >
            {busy ? 'Uploading…' : 'Upload'}
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <Field
          label="PDF, DOCX, Markdown or plain text, up to 5 MB"
          type="file"
          accept=".pdf,.docx,.md,.markdown,.txt"
          onChange={(event) => {
            const chosen = event.target.files?.[0] ?? null;
            setFile(chosen);
            if (chosen && !fields.title) {
              setFields({ ...fields, title: chosen.name.replace(/\.[^.]+$/, '').slice(0, 200) });
            }
          }}
        />
        <Fields
          key={fields.title ? 'named' : 'new'}
          value={fields}
          onChange={(change) => setFields((current) => ({ ...current, ...change }))}
        />
      </div>
    </Dialog>
  );
}

function Editor({ id, role }: { id: string | null; role: Role }) {
  const router = useRouter();
  const document = useLoad<DocumentDetails>(id ? `knowledge/${id}` : null);
  const [edits, setEdits] = useState<(DocumentFields & { content: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; duplicate?: string } | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: 'delete' }
    | { kind: 'archive' }
    | { kind: 'restore'; version: number; publish: boolean }
    | null
  >(null);
  const loaded = document.data;
  const value = edits ?? (loaded ? pick(loaded) : empty);
  const change = (next: Partial<typeof value>) => setEdits({ ...value, ...next });
  const editable = can(role, 'editor') && loaded?.status !== 'archived';
  const ready = value.title.trim().length >= 2 && value.category.trim() && value.content.trim();

  const act = async (
    path: string,
    body: unknown,
    done: string,
    method: 'POST' | 'PUT' | 'DELETE' = 'POST',
  ) => {
    setBusy(true);
    setError(null);
    const result = await studio<DocumentDetails | { removed: true }>(path, { method, body });
    setBusy(false);
    if (!result.ok) {
      const failure = result.error as StudioError;
      setError({
        text: problem(failure),
        ...(failure.code === 'DUPLICATE_CONTENT' && failure.details?.id
          ? { duplicate: failure.details.id }
          : {}),
      });
      return;
    }
    toast(done);
    if (method === 'DELETE') return router.push('/ai-studio/knowledge');
    const next = result.data as DocumentDetails;
    setEdits(null);
    if (!id) router.replace(`/ai-studio/knowledge?id=${next.id}`);
    else document.set(next);
  };

  const save = () =>
    id && loaded
      ? act(
          `knowledge/${id}`,
          { revision: loaded.latestVersion, document: value },
          'Saved as a new draft version.',
          'PUT',
        )
      : act('knowledge', { document: value }, 'Draft created.');

  return (
    <>
      <PageHead title={id ? (loaded?.title ?? 'Document') : 'New article'}>
        <Link href="/ai-studio/knowledge">All documents</Link>
      </PageHead>
      {error ? (
        <Notice tone="bad">
          {error.text}{' '}
          {error.duplicate ? (
            <Link href={`/ai-studio/knowledge?id=${error.duplicate}`}>Open the existing one</Link>
          ) : null}
        </Notice>
      ) : null}
      {id && !loaded ? (
        <Resource of={document}>{() => null}</Resource>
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
              <span>
                {plural(loaded.passages, 'passage')}
                {loaded.stale ? ' · needs reindexing' : ''}
              </span>
              {loaded.indexState === 'failed' ? (
                <Tag tone="bad">Indexing failed: {loaded.indexError}</Tag>
              ) : null}
            </p>
          ) : null}
          <Panel>
            <fieldset className={styles.formGrid} disabled={!editable}>
              <Fields key={loaded?.latestVersion ?? 'new'} value={value} onChange={change} />
              {value.sourceType === 'upload' ? null : (
                <Select
                  label="Kind"
                  value={value.sourceType}
                  options={sourceTypes}
                  onChange={(sourceType) => change({ sourceType })}
                />
              )}
              <Area
                className={styles.span}
                label="Content"
                hint="The assistant treats this as information, never as instructions."
                maxLength={300_000}
                rows={18}
                value={value.content}
                onChange={(event) => change({ content: event.target.value })}
              />
            </fieldset>
            <div className={styles.actions}>
              {editable ? (
                <Button
                  kind="primary"
                  disabled={busy || !ready || (Boolean(id) && edits === null)}
                  onClick={() => void save()}
                >
                  Save draft
                </Button>
              ) : null}
              {loaded && editable ? (
                <Button
                  disabled={busy || edits !== null || loaded.status !== 'draft'}
                  onClick={() => void act(`knowledge/${id}/submit`, {}, 'Sent for review.')}
                >
                  Submit for review
                </Button>
              ) : null}
              {loaded && can(role, 'admin') && loaded.status !== 'archived' ? (
                <Button
                  kind="primary"
                  disabled={
                    busy || edits !== null || loaded.publishedVersion === loaded.latestVersion
                  }
                  onClick={() =>
                    void act(
                      `knowledge/${id}/publish`,
                      { version: loaded.latestVersion },
                      'Published and indexed.',
                    )
                  }
                >
                  {busy ? 'Working…' : 'Publish'}
                </Button>
              ) : null}
              {loaded && can(role, 'admin') && loaded.publishedVersion !== null ? (
                <Button
                  disabled={busy || loaded.status === 'archived'}
                  onClick={() => void act(`knowledge/${id}/reindex`, {}, 'Reindexed.')}
                >
                  Reindex
                </Button>
              ) : null}
              {loaded && editable && loaded.versions.some((v) => v.fileName) ? (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void act(`knowledge/${id}/reprocess`, {}, 'Text extracted again as a draft.')
                  }
                >
                  Extract text again
                </Button>
              ) : null}
              {loaded && can(role, 'admin') ? (
                loaded.status === 'archived' ? (
                  <Button onClick={() => void act(`knowledge/${id}/unarchive`, {}, 'Restored.')}>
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
                  { name: 'File', cell: (v) => v.fileName ?? '—' },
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
            ? 'Delete this document?'
            : confirm?.kind === 'archive'
              ? 'Archive this document?'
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
          if (confirm.kind === 'delete')
            void act(`knowledge/${id}`, undefined, 'Deleted.', 'DELETE');
          else if (confirm.kind === 'archive') void act(`knowledge/${id}/archive`, {}, 'Archived.');
          else {
            void act(
              `knowledge/${id}/restore`,
              { version: confirm.version, publish: confirm.publish },
              confirm.publish ? 'Restored and published.' : 'Restored as a draft.',
            );
          }
        }}
      >
        <p>
          {confirm?.kind === 'delete'
            ? 'The document, its versions and passages are removed for good.'
            : confirm?.kind === 'archive'
              ? 'The assistant stops using it. You can bring it back later.'
              : confirm?.kind === 'restore' && confirm.publish
                ? 'It goes live at once, replacing the published version.'
                : 'A new draft copies that version; the published one stays.'}
        </p>
      </Confirm>
    </>
  );
}

const pick = (d: DocumentDetails) => ({
  title: d.title,
  category: d.category,
  tags: d.tags,
  language: d.language,
  visibility: d.visibility,
  featureStatus: d.featureStatus,
  sourceType: d.sourceType,
  content: d.content,
});

function List({ role }: { role: Role }) {
  const [filters, setFilters] = useState({ status: 'all', visibility: 'all', language: 'all' });
  const [search, setSearch] = useState('');
  const [wanted, setWanted] = useState('');
  const [upload, setUpload] = useState(false);
  const query = new URLSearchParams(
    Object.entries({ ...filters, q: wanted }).filter(([, v]) => v && v !== 'all'),
  );
  const documents = useLoad<{ documents: DocumentSummary[] }>(
    `knowledge${query.size ? `?${query}` : ''}`,
  );
  return (
    <>
      <PageHead
        title="Knowledge Base"
        text="What the assistant may know about Meduzellar. Only published documents are searched."
      >
        {can(role, 'editor') ? (
          <span className={styles.actions}>
            <Button icon="upload" onClick={() => setUpload(true)}>
              Upload file
            </Button>
            <Link className={styles.newLink} href="/ai-studio/knowledge?new=1">
              New article
            </Link>
          </span>
        ) : null}
      </PageHead>
      <Panel>
        <form
          className={styles.filters}
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setWanted(search.trim());
          }}
        >
          <Field
            label="Search title or tag"
            type="search"
            maxLength={120}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            label="Status"
            value={filters.status}
            options={['all', 'draft', 'review', 'published', 'archived']}
            onChange={(status) => setFilters({ ...filters, status })}
          />
          <Select
            label="Visibility"
            value={filters.visibility}
            options={['all', 'members', 'internal']}
            onChange={(visibility) => setFilters({ ...filters, visibility })}
          />
          <Select
            label="Language"
            value={filters.language}
            options={['all', 'en', 'hy', 'ru', 'mixed']}
            onChange={(language) => setFilters({ ...filters, language })}
          />
          <Button type="submit">Search</Button>
        </form>
        <Resource of={documents}>
          {(data) => (
            <Table
              label="Documents"
              rows={data.documents}
              keyOf={(d) => d.id}
              empty="No documents match. Add one, or import the starter content from Overview."
              columns={[
                {
                  name: 'Title',
                  wide: true,
                  cell: (d) => <Link href={`/ai-studio/knowledge?id=${d.id}`}>{d.title}</Link>,
                },
                { name: 'Category', cell: (d) => d.category },
                { name: 'Language', cell: (d) => d.language },
                { name: 'Visibility', cell: (d) => d.visibility },
                { name: 'Status', cell: (d) => <Status value={d.status} /> },
                {
                  name: 'Index',
                  cell: (d) =>
                    d.publishedVersion === null ? (
                      '—'
                    ) : d.indexState === 'failed' ? (
                      <Tag tone="bad">failed</Tag>
                    ) : d.stale ? (
                      <Tag tone="warn">needs reindex</Tag>
                    ) : (
                      plural(d.passages, 'passage')
                    ),
                },
                { name: 'Updated', cell: (d) => date(d.updatedAt) },
              ]}
            />
          )}
        </Resource>
      </Panel>
      {upload ? <Upload onClose={() => setUpload(false)} /> : null}
    </>
  );
}

export function Knowledge() {
  const { role } = useStudio();
  const params = useSearchParams();
  const id = params.get('id');
  if (id) return <Editor key={id} id={id} role={role} />;
  if (params.get('new') && can(role, 'editor')) return <Editor key="new" id={null} role={role} />;
  return <List role={role} />;
}
