import {
  cloudDraftApi,
  feedMediaApi,
  resumeUpload,
  type CloudDraft,
  type CloudDraftBody,
} from './api';
import { autosaveDelay, readVersion, writeVersion } from './draft-sync';
import { useEffect, useRef, useState } from 'react';
import { projects, projectById } from '../../../../demo/network';
import { Dialog } from '../../../../components/shell/ui';
import { Icon } from '../../../../components/shell/icons';
import {
  blank,
  contentError,
  day,
  days,
  fold,
  hasWork,
  limits,
  tagsFor,
  type Draft,
  type Poll,
} from './rules';
import { readNotes, saveLocal, type LocalDraft } from './drafts';
import { Body, Project } from './content';
import { Gallery, inspect, type Media } from './media';
import s from './feed.module.css';

function PollEditor({ poll, update }: { poll: Poll; update: (next: Poll | null) => void }) {
  return (
    <fieldset>
      <legend>Anonymous poll</legend>
      <label>
        Question
        <input
          maxLength={200}
          value={poll.question}
          onChange={(e) => update({ ...poll, question: e.target.value })}
        />
      </label>
      {poll.options.map((option, i) => (
        <div key={i} className={s.line}>
          <input
            aria-label={'Option ' + (i + 1)}
            placeholder={'Option ' + (i + 1)}
            maxLength={80}
            value={option}
            onChange={(e) =>
              update({
                ...poll,
                options: poll.options.map((x, j) => (i === j ? e.target.value : x)),
              })
            }
          />
          {poll.options.length > 2 && (
            <button
              aria-label={'Remove option ' + (i + 1)}
              onClick={() => update({ ...poll, options: poll.options.filter((_, j) => i !== j) })}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <div className={s.row}>
        {poll.options.length < 6 && (
          <button onClick={() => update({ ...poll, options: [...poll.options, ''] })}>
            Add option
          </button>
        )}
        <select
          aria-label="Duration"
          value={poll.days}
          onChange={(e) => update({ ...poll, days: Number(e.target.value) })}
        >
          {days.map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'day' : 'days'}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={poll.multiple}
            onChange={(e) => update({ ...poll, multiple: e.target.checked })}
          />{' '}
          Multiple answers
        </label>
        <button onClick={() => update(null)}>Remove poll</button>
      </div>
    </fieldset>
  );
}
const newDraft = (): LocalDraft => ({ id: '', version: 0, at: 0, body: blank() });
function summary(d: Draft) {
  return (
    d.text.trim() ||
    d.poll?.question ||
    d.tags ||
    d.links.map((x) => x.id).join(', ') ||
    d.missing.join(', ') ||
    'Poll'
  );
}
export function Composer({ storage }: { storage: string }) {
  const shell = useRef<HTMLElement>(null);
  const [record, setRecord] = useState(newDraft);
  const [list, setList] = useState<LocalDraft[]>([]);
  const [open, setOpen] = useState<'editor' | 'list' | 'preview' | 'close' | null>(null);
  const [status, setStatus] = useState(''),
    [error, setError] = useState('');
  const [media, setMedia] = useState<Media[]>([]);
  const [allItems, setAllItems] = useState(false);
  const [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState(''),
    [oldest, setOldest] = useState(false);
  const [conflict, setConflict] = useState<LocalDraft | null>(null);
  const [cloud, setCloud] = useState<Awaited<ReturnType<typeof cloudDraftApi.list>> | null>(null);
  const [remote, setRemote] = useState<CloudDraft | null>(null);
  const [receipt, setReceipt] = useState<{ state: string; postId?: string | undefined } | null>(
    null,
  );
  const [cloudStatus, setCloudStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [storedMedia, setStoredMedia] = useState<CloudDraft['media']>([]);
  const session = useRef<AbortController | null>(null);
  const inflight = useRef(false);
  const active = useRef('');
  const pending = useRef<{ id: string; body: CloudDraftBody } | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    return () => controller.abort();
  }, [storage]);
  useEffect(() => {
    if (open !== 'list') return;
    let alive = true;
    const timer = setTimeout(
      () =>
        void cloudDraftApi.list(search, oldest ? 'oldest' : 'newest').then((result) => {
          if (alive) setCloud(result);
        }),
      250,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, oldest, search, storage]);
  async function sync(id: string, body: CloudDraftBody, override?: number) {
    const signal = session.current?.signal;
    if (!signal || signal.aborted || !id) return;
    if (navigator.onLine === false) {
      pending.current = { id, body };
      setCloudStatus('Offline. Draft saved locally.');
      return;
    }
    if (inflight.current) {
      pending.current = { id, body };
      return;
    }
    inflight.current = true;
    setSaving(true);
    setCloudStatus('Saving to server…');
    const marker = sequence.current;
    try {
      const result = await cloudDraftApi.save(
        id,
        override ?? readVersion(storage, id),
        body,
        signal,
      );
      if (signal.aborted) return;
      const same = marker === sequence.current && active.current === id;
      if (result.ok) {
        if (result.data.state === 'active') {
          writeVersion(storage, id, result.data.version);
          if (same) {
            setRemote(null);
            setReceipt(null);
            setCloudStatus(pending.current || since.current ? 'Sync pending' : 'Saved to server');
          }
        } else if (same) {
          if (result.data.state === 'draft-limit')
            setCloudStatus('Draft limit reached. Manage drafts to resume synchronization.');
          else {
            const get = await cloudDraftApi.get(id);
            if (!signal.aborted && marker === sequence.current) {
              const data = get.ok ? get.data : result.data;
              setReceipt({ state: data.state, postId: 'postId' in data ? data.postId : undefined });
              setCloudStatus('Draft is ' + data.state + '. Local work retained.');
            }
          }
        }
        return;
      }
      if (!same) return;
      if (result.error.fields?.some((field) => field.code === 'STORAGE_LIMIT')) {
        setCloudStatus('Storage limit reached. Remove an attachment or manage drafts.');
        return;
      }
      if (result.error.code === 'STATE_CONFLICT') {
        const current = await cloudDraftApi.get(id);
        if (signal.aborted || marker !== sequence.current) return;
        if (current.ok && current.data.state === 'active') {
          setRemote(current.data);
          setCloudStatus('Draft changed or media quota reached. Review the server version.');
          return;
        }
      }
      setCloudStatus('Sync failed. Local recovery remains available.');
    } finally {
      inflight.current = false;
      if (!signal.aborted) {
        setSaving(false);
        const next = pending.current;
        pending.current = null;
        if (next && active.current === next.id) void sync(next.id, next.body);
      }
    }
  }
  useEffect(() => {
    function reconnect() {
      const next = pending.current;
      if (next && next.id === active.current) {
        pending.current = null;
        void sync(next.id, next.body);
      }
    }
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  });
  async function openCloud(id: string, preview = false) {
    const marker = ++sequence.current,
      signal = session.current?.signal;
    const result = await cloudDraftApi.get(id);
    if (signal?.aborted || marker !== sequence.current) return;
    if (!result.ok || result.data.state !== 'active') {
      setCloudStatus('Server draft unavailable.');
      return;
    }
    const server = result.data;
    let local: LocalDraft | undefined;
    try {
      local = readNotes(storage, Date.now()).posts.find((d) => d.id === id);
    } catch {
      /* The server copy can still open. */
    }
    const version = readVersion(storage, id);
    if (
      !switchTo(
        local ?? { id, version: 0, at: Date.parse(server.updatedAt), body: server.body },
        local && version !== server.version ? (local.cloudMedia ?? []) : server.media,
      )
    )
      return;
    if (local && version !== server.version) {
      setRemote(server);
      setCloudStatus('Review the local and server versions.');
    } else if (!local) writeVersion(storage, id, server.version);
    if (preview) setOpen('preview');
  }
  async function resumeAttachment(id: string, file?: File) {
    const marker = sequence.current;
    const signal = session.current?.signal;
    setBusy(true);
    try {
      const result = file
        ? await resumeUpload(id, file, {
            ...(signal ? { signal } : {}),
            progress: (n, total) => {
              if (!signal?.aborted && marker === sequence.current)
                setCloudStatus('Uploaded ' + n + '/' + total + ' bytes');
            },
          })
        : await feedMediaApi.action(id, 'retry');
      if (signal?.aborted || marker !== sequence.current) return;
      if (result.ok) {
        setStoredMedia((rows) =>
          rows.map((row) =>
            row.id === id
              ? {
                  id,
                  state: result.data.state,
                  received: result.data.received,
                  bytes: result.data.bytes,
                }
              : row,
          ),
        );
        setCloudStatus('Upload status updated.');
      } else
        setCloudStatus(
          'Upload interrupted. Select the original file again or remove the attachment.',
        );
    } catch {
      if (!signal?.aborted && marker === sequence.current)
        setCloudStatus('Could not resume this upload.');
    } finally {
      if (!signal?.aborted && marker === sequence.current) setBusy(false);
    }
  }
  async function cloudAction(id: string, version: number, action: 'delete' | 'keep' | 'publish') {
    if (
      action !== 'keep' &&
      !window.confirm(
        action === 'publish' ? 'Publish this saved server draft?' : 'Delete this server draft?',
      )
    )
      return;
    const marker = sequence.current,
      signal = session.current?.signal;
    setSaving(true);
    try {
      const result = await cloudDraftApi.action(id, version, action, true);
      if (signal?.aborted || marker !== sequence.current) return;
      if (!result.ok) {
        setCloudStatus('Could not apply this action. Review the server version.');
        return;
      }
      if (result.data.state === 'active') {
        if (readVersion(storage, id) === version) writeVersion(storage, id, result.data.version);
      } else setReceipt({ state: result.data.state, postId: result.data.postId });
      setCloudStatus(
        action === 'keep'
          ? 'Draft retention renewed'
          : action === 'publish'
            ? 'Draft published'
            : 'Server draft deleted',
      );
      if (open === 'list') {
        const list = await cloudDraftApi.list(search, oldest ? 'oldest' : 'newest');
        if (!signal?.aborted && marker === sequence.current) setCloud(list);
      }
    } finally {
      if (!signal?.aborted) setSaving(false);
    }
  }
  useEffect(() => {
    const node = shell.current;
    function cancel(event: Event) {
      if ((event.target as Element).closest('dialog') !== node?.querySelector('dialog')) return;
      if (open === 'close' || (open === 'editor' && (dirty || media.length))) {
        event.preventDefault();
        setOpen(open === 'close' ? 'editor' : 'close');
      }
    }
    node?.addEventListener('cancel', cancel, true);
    return () => node?.removeEventListener('cancel', cancel, true);
  }, [open, dirty, media.length]);
  const edit = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());
  const revision = useRef(0),
    since = useRef(0);
  const body = record.body;
  const recover = { ...body, missing: [...body.missing, ...media.map((m) => m.file.name)] };
  const work = hasWork(recover) || storedMedia.length > 0;
  const choices = [
    ...(body.text.trim() ? ['text'] : []),
    ...(media.length || storedMedia.length ? ['media'] : []),
    ...body.links.map((l) => l.kind + ':' + l.id),
    ...(body.poll ? ['poll'] : []),
  ];
  const primary = choices.includes(body.primary) ? body.primary : (choices[0] ?? 'text');
  const invalid = contentError({ ...body, primary }, media.length + storedMedia.length);
  const full = list.length >= 50;
  function reload() {
    try {
      setList(readNotes(storage, Date.now()).posts);
    } catch {
      setStatus('Local storage unavailable. Keep this page open.');
    }
  }
  useEffect(() => {
    const live = urls.current;
    try {
      setList(readNotes(storage, Date.now()).posts);
    } catch {
      setStatus('Local storage unavailable. Keep this page open.');
    }
    return () => {
      revision.current++;
      for (const url of live) URL.revokeObjectURL(url);
      live.clear();
    };
  }, [storage]);
  function update(changes: Partial<Draft>) {
    if (!since.current) since.current = Date.now();
    setDirty(true);
    setStatus('Unsaved changes');
    setCloudStatus('Sync pending');
    setRecord((prev) => ({
      ...prev,
      id: prev.id || crypto.randomUUID(),
      body: { ...prev.body, ...changes },
    }));
  }
  function store(close = false, copy = false, expected = record.version) {
    if (!work || busy) return;
    try {
      const saved = saveLocal(storage, {
        ...record,
        id: copy ? crypto.randomUUID() : record.id,
        version: copy ? 0 : expected,
        body: { ...recover, primary },
        cloudMedia: storedMedia,
      });
      if (saved.kind === 'conflict') {
        if (saved.old) setConflict(saved.old);
        setStatus('This version changed. Compare before saving.');
        return;
      }
      if (saved.kind === 'full') {
        setStatus('Local draft storage is full. Keep this editor open.');
        active.current = record.id;
        if (!remote && !receipt)
          void sync(record.id, { ...recover, primary, media: storedMedia.map((m) => m.id) });
        return;
      }
      since.current = 0;
      setDirty(false);
      setConflict(null);
      setRecord({ ...saved.updated, body: { ...body, primary } });
      setList(saved.posts);
      setStatus(
        'Saved in this tab only.' + (media.length ? ' Files need reselection after reload.' : ''),
      );
      active.current = saved.updated.id;
      if (!remote && !receipt)
        void sync(saved.updated.id, { ...recover, primary, media: storedMedia.map((m) => m.id) });
      if (close) setOpen(null);
    } catch {
      setStatus('Local save failed. Keep this page open.');
      if (record.id && !remote && !receipt) {
        active.current = record.id;
        void sync(record.id, { ...recover, primary, media: storedMedia.map((m) => m.id) });
      }
    }
  }
  const save = useRef(() => {});
  useEffect(() => {
    save.current = () => store();
  });
  useEffect(() => {
    if (!dirty || !work || busy || conflict) return;
    const timer = setTimeout(() => save.current(), autosaveDelay(since.current, Date.now()));
    return () => clearTimeout(timer);
  }, [dirty, work, busy, conflict, record, media]);
  useEffect(() => {
    if (!dirty && !media.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, media.length]);
  function switchTo(next?: LocalDraft, remoteMedia: CloudDraft['media'] = []) {
    if (next && next.id === record.id && next.version === record.version && !remoteMedia.length) {
      setOpen('editor');
      return true;
    }
    if (
      (dirty || media.length) &&
      !window.confirm('Leave this edit? Unsaved changes and selected files will be lost.')
    )
      return false;
    sequence.current++;
    active.current = next?.id ?? '';
    pending.current = null;
    setRemote(null);
    setReceipt(null);
    setStoredMedia(remoteMedia.length ? remoteMedia : (next?.cloudMedia ?? []));
    setCloudStatus('');
    revision.current++;
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current.clear();
    setBusy(false);
    setRecord(next ?? newDraft());
    setDirty(false);
    since.current = 0;
    setMedia([]);
    setConflict(null);
    setStatus('');
    setError('');
    setOpen('editor');
    return true;
  }
  function manage(target: LocalDraft, remove: boolean) {
    if (remove && !window.confirm('Discard this local draft and its changes?')) return;
    try {
      const result = saveLocal(storage, target, remove);
      if (result.kind !== 'stored') {
        setStatus('This draft changed. Review the current version.');
        reload();
        return;
      }
      setList(result.posts);
      if (target.id === record.id) {
        if (remove) {
          for (const url of urls.current) URL.revokeObjectURL(url);
          urls.current.clear();
          setMedia([]);
          setRecord(newDraft());
          setDirty(false);
          setConflict(null);
          since.current = 0;
          setStatus('Draft discarded.');
          setOpen(null);
        } else setRecord({ ...record, version: result.updated.version, at: result.updated.at });
      }
    } catch {
      setStatus('Could not change this draft.');
    }
  }
  function format(before: string, after = '', fallback = '') {
    const node = edit.current;
    if (!node) return;
    const start = node.selectionStart,
      end = node.selectionEnd;
    const text =
      body.text.slice(0, start) +
      before +
      (body.text.slice(start, end) || fallback) +
      after +
      body.text.slice(end);
    if (text.length > limits.text) return;
    update({ text });
    node.focus();
    requestAnimationFrame(() =>
      node.setSelectionRange(
        start + before.length,
        start + before.length + (end - start || fallback.length),
      ),
    );
  }
  async function attach(selection: File[]) {
    if (!selection.length || busy) return;
    const current = ++revision.current;
    setBusy(true);
    setError('');
    const added: Media[] = [];
    function cancelled() {
      if (current === revision.current) return false;
      for (const item of added) {
        urls.current.delete(item.url);
        URL.revokeObjectURL(item.url);
      }
      return true;
    }
    const failures: string[] = [];
    for (const file of selection) {
      if (cancelled()) return;
      const kind = file.type.startsWith('image/') ? 'image' : 'video';
      if (
        [...media, ...added].filter((m) => m.kind === kind).length >= (kind === 'image' ? 10 : 3)
      ) {
        failures.push('Limit of 10 images and 3 videos.');
        break;
      }
      try {
        const m = await inspect(file);
        if (cancelled()) {
          URL.revokeObjectURL(m.url);
          return;
        }
        urls.current.add(m.url);
        added.push(m);
      } catch {
        failures.push(file.name + ' could not be verified. Check the format, dimensions and size.');
      }
    }
    if (cancelled()) return;
    if (added.length) {
      setMedia([...media, ...added]);
      const missing = [...body.missing];
      for (const m of added) {
        const i = missing.indexOf(m.file.name);
        if (i !== -1) missing.splice(i, 1);
      }
      update({ missing });
    }
    setBusy(false);
    setError(failures.join(' '));
  }
  const statusLine = (
    <p role="status" className={s.note}>
      {status}
    </p>
  );
  return (
    <section ref={shell} className={s.card} aria-label="Create a post">
      <button className={s.write} onClick={() => setOpen('editor')}>
        <Icon name="plus" size={20} />
        {work ? 'Continue editing' : 'Share an update, a project or a question'}
      </button>
      <div className={s.row}>
        <button
          onClick={() => {
            setOpen('editor');
            files.current?.click();
          }}
        >
          <Icon name="image" size={17} />
          Media
        </button>
        <button
          onClick={() => {
            setOpen('editor');
            if (!body.poll)
              update({ poll: { question: '', options: ['', ''], multiple: false, days: 7 } });
          }}
        >
          Poll
        </button>
        <button
          onClick={() => {
            reload();
            setOpen('list');
          }}
        >
          My drafts ({list.length})
        </button>
        {work && <button onClick={() => switchTo()}>New draft</button>}
      </div>
      <input
        ref={files}
        hidden
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
        onChange={(e) => {
          void attach(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {!open && statusLine}
      <Dialog
        open={!!open}
        title={
          open === 'list' ? 'My drafts' : open === 'preview' ? 'Post preview' : 'Create a draft'
        }
        className={s.sheet}
        onClose={() => setOpen(open === 'editor' && (dirty || media.length) ? 'close' : null)}
      >
        <div className={s.stack}>
          <p className={s.note}>
            Local recovery stays in this browser tab. Server changes require a confirmed save.
          </p>
          {statusLine}
          <p role="status">{cloudStatus}</p>
          {receipt && (
            <div className={s.row}>
              {receipt.postId && <a href={'/network#' + receipt.postId}>View post</a>}
              <button
                onClick={() => {
                  const key = crypto.randomUUID();
                  sequence.current++;
                  active.current = key;
                  setRecord({ ...record, id: key, version: 0 });
                  setReceipt(null);
                  setDirty(true);
                  since.current = Date.now();
                }}
              >
                Save as new draft
              </button>
            </div>
          )}
          {open === 'close' ? (
            <div className={s.row}>
              <button onClick={() => store(true)}>Save &amp; close</button>
              <button onClick={() => setOpen('editor')}>Continue editing</button>
              <button
                onClick={() => {
                  if (
                    window.confirm('Discard unsaved editor changes? The saved draft will remain.')
                  ) {
                    setDirty(false);
                    setOpen(null);
                    setRecord(newDraft());
                    for (const url of urls.current) URL.revokeObjectURL(url);
                    urls.current.clear();
                    setMedia([]);
                    setStoredMedia([]);
                    setRemote(null);
                    setReceipt(null);
                    active.current = '';
                    sequence.current++;
                  }
                }}
              >
                Discard unsaved changes
              </button>
            </div>
          ) : open === 'list' ? (
            <>
              <div className={s.row}>
                <input
                  type="search"
                  aria-label="Search drafts"
                  placeholder="Search drafts"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button onClick={() => setOldest(!oldest)}>
                  {oldest ? 'Oldest first' : 'Newest first'}
                </button>
              </div>
              {cloud?.ok && (
                <section className={s.stack}>
                  <p>
                    {cloud.data.usage.count}/{cloud.data.usage.countLimit} server drafts ·{' '}
                    {cloud.data.usage.bytes.toLocaleString()}/
                    {cloud.data.usage.byteLimit.toLocaleString()} bytes
                    {cloud.data.usage.warning ? ' · Approaching limit' : ''}
                  </p>
                  {!cloud.data.items.length && <p>No matching server drafts.</p>}
                  {!search && cloud.data.items[0] && (
                    <button onClick={() => void openCloud(cloud.data.items[0]!.id)}>
                      Continue server draft
                    </button>
                  )}
                  {cloud.data.items.map((d) => (
                    <section key={d.id} className={s.card}>
                      <p className={s.two}>{d.summary || d.primary}</p>
                      <small>
                        {new Date(d.updatedAt).toLocaleString()}
                        {d.warning ? ' · Expires soon' : ''}
                      </small>
                      <div className={s.row}>
                        <button onClick={() => void openCloud(d.id)}>Edit server draft</button>
                        <button onClick={() => void openCloud(d.id, true)}>Preview</button>
                        <button
                          disabled={saving}
                          onClick={() => void cloudAction(d.id, d.version, 'keep')}
                        >
                          Keep
                        </button>
                        <button
                          disabled={saving}
                          onClick={() => void cloudAction(d.id, d.version, 'delete')}
                        >
                          Delete
                        </button>
                      </div>
                    </section>
                  ))}
                  {cloud.data.cursor && (
                    <button
                      onClick={() => {
                        const current = cloud.data;
                        void cloudDraftApi
                          .list(search, oldest ? 'oldest' : 'newest', current.cursor ?? undefined)
                          .then((next) => {
                            if (next.ok)
                              setCloud((prev) =>
                                prev?.ok && prev.data === current
                                  ? {
                                      ...next,
                                      data: {
                                        ...next.data,
                                        items: [...current.items, ...next.data.items],
                                      },
                                    }
                                  : prev,
                              );
                          });
                      }}
                    >
                      Load more server drafts
                    </button>
                  )}
                </section>
              )}
              {cloud && !cloud.ok && <p>Server drafts are unavailable.</p>}
              {list.length >= 40 && (
                <p>{list.length} of 50 drafts used. Manage drafts to free space.</p>
              )}
              {list[0] && <button onClick={() => switchTo(list[0])}>Continue last draft</button>}
              {!list.length && <p>No drafts in this tab.</p>}
              {list
                .filter((x) => fold(summary(x.body)).includes(fold(search)))
                .sort((a, b) => (oldest ? a.at - b.at : b.at - a.at))
                .map((d) => (
                  <section key={d.id} className={s.card}>
                    <p className={s.two}>{summary(d.body)}</p>
                    <small>{new Date(d.at).toLocaleString()}</small>
                    <div className={s.row}>
                      <button onClick={() => switchTo(d)}>Edit</button>
                      <button onClick={() => manage(d, true)}>Discard</button>
                      {Date.now() - d.at >= 53 * day && (
                        <>
                          <span>Expires within 7 days</span>
                          <button onClick={() => manage(d, false)}>Keep draft</button>
                        </>
                      )}
                    </div>
                  </section>
                ))}
              <button onClick={() => switchTo()}>New draft</button>
            </>
          ) : open === 'preview' ? (
            <>
              <small>
                {body.audience} · Comments: {body.responses} · Downloads{' '}
                {body.download ? 'on' : 'off'}
              </small>
              <Body
                text={body.text}
                attached={!!(body.links.length || media.length || body.poll)}
              />
              {choices
                .filter((x) => x !== 'text')
                .sort((a, b) => Number(b === primary) - Number(a === primary))
                .slice(0, allItems ? undefined : primary === 'text' ? 2 : 3)
                .map((id) =>
                  id === 'media' ? (
                    <Gallery key={id} items={media} />
                  ) : id === 'poll' && body.poll ? (
                    <fieldset key={id}>
                      <legend>{body.poll.question}</legend>
                      {body.poll.options.map((x) => (
                        <p key={x}>{x}</p>
                      ))}
                      <small>
                        Anonymous · {body.poll.multiple ? 'Multiple choices' : 'Single choice'} ·{' '}
                        {body.poll.days} days
                      </small>
                    </fieldset>
                  ) : (
                    <Project key={id} id={id.split(':')[1] ?? ''} small={id !== primary} />
                  ),
                )}
              {choices.filter((x) => x !== primary && x !== 'text').length > 2 && (
                <button onClick={() => setAllItems(!allItems)}>
                  {allItems ? 'Show less' : 'View more'}
                </button>
              )}
              <div className={s.row}>
                {tagsFor('', body.tags).map((t) => (
                  <span key={t}>#{t}</span>
                ))}
              </div>
              <button className={s.primary} onClick={() => setOpen('editor')}>
                Return to editor
              </button>
            </>
          ) : (
            <>
              <label>
                Audience
                <select
                  value={body.audience}
                  onChange={(e) => update({ audience: e.target.value as Draft['audience'] })}
                >
                  {['Public', 'Connections', 'Followers', 'Only Me'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <div className={s.row}>
                {[
                  ['Bold', '**', '**'],
                  ['Italic', '*', '*'],
                  ['Underline', '__', '__'],
                  ['Bullet', '\n• ', ''],
                  ['Number', '\n1. ', ''],
                  ['Link', 'https://', ''],
                  ['Mention', '@', ''],
                  ['Tag', '#', ''],
                  ['Emoji', '🙂', ''],
                ].map(([label, b, a]) => (
                  <button key={label} onClick={() => format(b!, a)}>
                    {label}
                  </button>
                ))}
              </div>
              <textarea
                ref={edit}
                rows={5}
                maxLength={5000}
                aria-label="Post text"
                placeholder="Share an update…"
                value={body.text}
                onChange={(e) => update({ text: e.target.value })}
              />
              <small>{body.text.length} / 5,000</small>
              <input
                aria-label="Hashtags"
                maxLength={500}
                placeholder="Up to 5 hashtags"
                value={body.tags}
                onChange={(e) => update({ tags: e.target.value })}
              />
              <fieldset>
                <legend>Projects</legend>
                {projects.map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={body.links.some((x) => x.id === p.id)}
                      onChange={(e) =>
                        update({
                          links: e.target.checked
                            ? [...body.links, { kind: 'project', id: p.id }]
                            : body.links.filter((x) => x.id !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))}
              </fieldset>
              {body.poll ? (
                <PollEditor poll={body.poll} update={(poll) => update({ poll })} />
              ) : (
                <button
                  onClick={() =>
                    update({ poll: { question: '', options: ['', ''], multiple: false, days: 7 } })
                  }
                >
                  Add poll
                </button>
              )}
              <button disabled={busy} onClick={() => files.current?.click()}>
                {busy ? 'Checking files…' : 'Choose photos or videos'}
              </button>
              <small>
                Preview only. Up to 10 images (20 MB, 4096 px) and 3 videos (500 MB, 4K, 10 min).
                Files stay in memory.
              </small>
              {error && <p role="alert">{error}</p>}
              {busy && (
                <button
                  onClick={() => {
                    revision.current++;
                    setBusy(false);
                  }}
                >
                  Cancel selection
                </button>
              )}
              {body.missing.map((name, i) => (
                <div className={s.row} key={i}>
                  {name}
                  <button onClick={() => files.current?.click()}>Select file again</button>
                  <button
                    onClick={() => update({ missing: body.missing.filter((_, j) => i !== j) })}
                  >
                    Remove
                  </button>
                </div>
              ))}
              {media.map((m, i) => (
                <div key={m.id} className={s.stack}>
                  <div className={s.row}>
                    <span>{m.file.name}</span>
                    {i > 0 && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          const items = [...media];
                          items.splice(i, 1);
                          items.splice(i - 1, 0, m);
                          setMedia(items);
                          update({});
                        }}
                      >
                        Move earlier
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => {
                        URL.revokeObjectURL(m.url);
                        urls.current.delete(m.url);
                        setMedia(media.filter((x) => x.id !== m.id));
                        update({});
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  {m.kind === 'image' && (
                    <input
                      maxLength={500}
                      value={m.alt}
                      placeholder="Alternative text"
                      aria-label={'Alternative text for ' + m.file.name}
                      onChange={(e) =>
                        setMedia(
                          media.map((x) => (x.id === m.id ? { ...x, alt: e.target.value } : x)),
                        )
                      }
                    />
                  )}
                </div>
              ))}
              {choices.length > 1 && (
                <label>
                  Primary item
                  <select value={primary} onChange={(e) => update({ primary: e.target.value })}>
                    {choices.map((x) => (
                      <option key={x} value={x}>
                        {projectById(x.split(':')[1] ?? '')?.name ?? x}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Who can comment
                <select
                  value={body.responses}
                  onChange={(e) => update({ responses: e.target.value as Draft['responses'] })}
                >
                  {['Everyone', 'Connections', 'Followers', 'Connections or followers', 'Off'].map(
                    (x) => (
                      <option key={x}>{x}</option>
                    ),
                  )}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={body.download}
                  onChange={(e) => update({ download: e.target.checked })}
                />{' '}
                Allow downloads
              </label>
              {invalid && work && <p role="alert">{invalid}</p>}
              {!!storedMedia.length && (
                <section>
                  <h3>Server attachments</h3>
                  {storedMedia.map((m) => (
                    <div className={s.row} key={m.id}>
                      <span>
                        {m.state} · {m.received}/{m.bytes} bytes
                      </span>
                      {['CREATED', 'UPLOADING'].includes(m.state) && (
                        <label>
                          Select file again{' '}
                          <input
                            type="file"
                            disabled={busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void resumeAttachment(m.id, file);
                            }}
                          />
                        </label>
                      )}
                      {m.state === 'FAILED' && (
                        <button disabled={busy} onClick={() => void resumeAttachment(m.id)}>
                          Retry processing
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setStoredMedia(storedMedia.filter((x) => x.id !== m.id));
                          update({});
                        }}
                      >
                        Remove attachment
                      </button>
                    </div>
                  ))}
                </section>
              )}
              {remote && (
                <section className={s.stack}>
                  <h3>Compare local and server versions</h3>
                  <details>
                    <summary>Compare content and settings</summary>
                    <pre>
                      {JSON.stringify({ ...recover, media: storedMedia.map((m) => m.id) }, null, 2)}
                    </pre>
                    <pre>{JSON.stringify(remote.body, null, 2)}</pre>
                  </details>
                  <div className={s.row}>
                    <button
                      disabled={saving}
                      onClick={() =>
                        void sync(
                          record.id,
                          { ...recover, primary, media: storedMedia.map((m) => m.id) },
                          remote.version,
                        )
                      }
                    >
                      Keep this version
                    </button>
                    <button
                      disabled={saving}
                      onClick={() => {
                        if (!window.confirm('Use the server version?')) return;
                        try {
                          const local = readNotes(storage, Date.now()).posts.find(
                            (x) => x.id === record.id,
                          );
                          if (local) saveLocal(storage, local, true);
                        } catch {
                          /* The server version remains available even if local storage failed. */
                        }
                        for (const url of urls.current) URL.revokeObjectURL(url);
                        urls.current.clear();
                        setMedia([]);
                        writeVersion(storage, remote.id, remote.version);
                        setDirty(false);
                        setRecord({
                          id: remote.id,
                          version: 0,
                          body: remote.body,
                          at: Date.parse(remote.updatedAt),
                        });
                        setStoredMedia(remote.media);
                        setRemote(null);
                        setCloudStatus('Server version loaded');
                      }}
                    >
                      Keep other version
                    </button>
                    <button
                      disabled={saving}
                      onClick={() => {
                        const id = crypto.randomUUID();
                        sequence.current++;
                        active.current = id;
                        setRemote(null);
                        setRecord({ ...record, id, version: 0 });
                        setDirty(true);
                        since.current = Date.now();
                      }}
                    >
                      Keep both
                    </button>
                  </div>
                </section>
              )}
              {conflict && (
                <section>
                  <h3>Compare changes</h3>
                  <p>This: {summary(body)}</p>
                  <p>Other: {summary(conflict.body)}</p>
                  <div className={s.row}>
                    <button onClick={() => store(false, false, conflict.version)}>Keep this</button>
                    <button onClick={() => switchTo(conflict)}>Keep other</button>
                    {!full && <button onClick={() => store(false, true)}>Keep both</button>}
                  </div>
                </section>
              )}
              <div className={s.row}>
                <button
                  disabled={!!invalid || busy}
                  onClick={() => {
                    setAllItems(false);
                    setOpen('preview');
                  }}
                >
                  Preview
                </button>
                <button disabled={!work || busy} onClick={() => store()}>
                  Save draft
                </button>
                <button disabled={!work || busy} className={s.primary} onClick={() => store(true)}>
                  Save &amp; close
                </button>
                {(full || cloudStatus.startsWith('Draft limit')) && (
                  <button onClick={() => setOpen('list')}>Manage drafts</button>
                )}
                {!dirty &&
                  !remote &&
                  !receipt &&
                  !saving &&
                  !media.length &&
                  !body.missing.length &&
                  cloudStatus === 'Saved to server' &&
                  readVersion(storage, record.id) > 0 && (
                    <button
                      onClick={() =>
                        void cloudAction(record.id, readVersion(storage, record.id), 'publish')
                      }
                    >
                      Publish saved draft
                    </button>
                  )}
                {(work || record.version > 0) && (
                  <button disabled={busy} onClick={() => manage(record, true)}>
                    Discard
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </Dialog>
    </section>
  );
}
