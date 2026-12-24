import { useState } from 'react';
import { ConversationAvatar } from '../avatar';
import { Modal, ConfirmDialog } from '../live/modal';
import {
  blank,
  colors,
  icons,
  contains,
  membership,
  toggle,
  type Folder,
  type Manager,
} from './folder-state';
import s from './folders.module.css';

export function Glyph({ icon, color }: { icon: Folder['icon']; color: Folder['color'] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke={colors[color]}
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[icon]} />
    </svg>
  );
}
const rules = [
  ['private', 'Private chats'],
  ['group', 'Groups'],
  ['channel', 'Channels'],
  ['unread', 'Unread conversations'],
] as const;
function Editor({ m, folder, focus }: { m: Manager; folder: Folder; focus: string | undefined }) {
  const [f, set] = useState(folder);
  const [q, search] = useState('');
  const update = (changes: Partial<Folder>) => set({ ...f, ...changes });
  const name = f.name.trim();
  const duplicate = m.folders.some(
    (other) => other.id !== f.id && other.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  const list = m.entries.filter(
    (e) =>
      (!f.hideArchive || !e.archived) &&
      e.chat.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  );
  const close = () => m.patch({ dialog: null });
  const title = f.id ? 'Edit Folder' : 'Create Folder';
  return (
    <Modal title={title} className={s.modal} onClose={close}>
      <form
        className={s.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!name || duplicate) return;
          const next = { ...f, name, id: f.id || crypto.randomUUID() };
          m.patch({
            folders: f.id
              ? m.folders.map((item) => (item.id === f.id ? next : item))
              : [...m.folders, next],
            open: true,
            dialog: null,
          });
        }}
      >
        <small>Temporary · Folders and favorites are not synced. Reloading clears them.</small>
        <label>
          Folder name <small>{f.name.length}/32</small>
          <input
            data-first-focus={!focus || undefined}
            required
            maxLength={32}
            value={f.name}
            placeholder="Enter a name"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        {(duplicate || (!name && f.name)) && (
          <span role="alert">
            {duplicate ? 'This name is already in use.' : 'Enter a folder name.'}
          </span>
        )}
        <fieldset>
          <legend>Folder icon</legend>
          <div className={s.grid}>
            {(Object.keys(icons) as Folder['icon'][]).map((icon) => (
              <button
                key={icon}
                type="button"
                title={icon}
                aria-label={icon}
                data-first-focus={(focus === 'Icon' && icon === f.icon) || undefined}
                aria-pressed={icon === f.icon}
                onClick={() => update({ icon })}
              >
                <Glyph icon={icon} color={f.color} />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Folder color</legend>
          <div className={s.row}>
            {(Object.keys(colors) as Folder['color'][]).map((color) => (
              <button
                type="button"
                key={color}
                aria-label={color}
                title={color}
                aria-pressed={color === f.color}
                data-first-focus={(focus === 'Color' && color === f.color) || undefined}
                onClick={() => update({ color })}
              >
                <span className={s.dot} style={{ backgroundColor: colors[color] }} />
              </button>
            ))}
          </div>
        </fieldset>
        <details>
          <summary>Folder rules · {f.rules.length}</summary>
          <small>
            Include chats matching any rule, plus manual selections. Uncheck a match to exclude it.
          </small>
          {rules.map(([key, title]) => (
            <label className={s.row} key={key}>
              <input
                type="checkbox"
                checked={f.rules.includes(key)}
                onChange={() => update({ rules: toggle(f.rules, key) })}
              />
              {title}
            </label>
          ))}
          <label className={s.row}>
            <input
              type="checkbox"
              checked={f.hideArchive}
              onChange={() => update({ hideArchive: !f.hideArchive })}
            />
            Exclude archived conversations
          </label>
        </details>
        <label>
          Select conversations · {m.entries.filter((e) => contains(f, e)).length} selected
          <input
            data-first-focus={focus === 'Chats' || undefined}
            type="search"
            placeholder="Search conversations"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className={s.row}>
          {[true, false].map((add) => (
            <button
              type="button"
              key={String(add)}
              disabled={!list.length}
              onClick={() => set(list.reduce((current, e) => membership(current, e, add), f))}
            >
              {add ? 'Select All' : 'Deselect All'}
            </button>
          ))}
        </div>
        <div className={s.list}>
          {list.map((e) => (
            <label className={s.row} key={e.chat.id}>
              <ConversationAvatar conversation={e.chat} />
              <span>
                {e.chat.name}
                <small>
                  {e.chat.kind === 'private' && e.chat.live ? 'Private' : 'Sample · ' + e.chat.kind}
                  {e.archived ? ' · Archived' : ''}
                </small>
              </span>
              <input
                type="checkbox"
                checked={contains(f, e)}
                onChange={() => set(membership(f, e, !contains(f, e)))}
              />
            </label>
          ))}
          {!list.length && (q ? 'No results' : 'No conversations available')}
        </div>
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className={s.primary} disabled={!name || duplicate}>
            {f.id ? 'Save changes' : title}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

export function Dialogs({ m }: { m: Manager }) {
  const d = m.dialog;
  const close = () => m.patch({ dialog: null });
  if (!d) return null;
  if (d.kind === 'edit') return <Editor m={m} folder={d.folder} focus={d.focus} />;
  if (d.kind === 'delete')
    return (
      <ConfirmDialog
        title="Delete Folder"
        text={'Remove “' + d.folder.name + '”? Conversations and messages will stay intact.'}
        onClose={close}
        actions={[
          {
            label: 'Delete Folder',
            danger: true,
            run: () =>
              m.patch({
                folders: m.folders.filter((f) => f.id !== d.folder.id),
                ...(m.active === d.folder.id ? { active: '', query: '' } : {}),
              }),
          },
        ]}
      />
    );
  if (d.kind === 'saved')
    return (
      <Modal title="Saved Messages" onClose={close}>
        <p>Preview only · Saving messages is unavailable. Nothing is stored or sent.</p>
      </Modal>
    );
  if (d.kind === 'order') {
    const i = m.folders.findIndex((f) => f.id === d.folder.id);
    return (
      <Modal title="Reorder Folder" onClose={close}>
        <div className={s.form}>
          {d.folder.name} · {i + 1} of {m.folders.length}
          {[-1, 1].map((step) => (
            <button
              key={step}
              disabled={!m.folders[i + step]}
              onClick={() => {
                const folders = [...m.folders];
                folders.splice(i, 1);
                folders.splice(i + step, 0, d.folder);
                m.patch({ folders });
              }}
            >
              Move {step === 1 ? 'down' : 'up'}
            </button>
          ))}
          <button onClick={close}>Done</button>
        </div>
      </Modal>
    );
  }
  if (d.kind !== 'assign') return null;
  const entry = m.entries.find((e) => e.chat.id === d.id);
  if (!entry) return null;
  return (
    <Modal title="Organize conversation" onClose={close}>
      <div className={s.form}>
        {entry.chat.name}
        <small>Temporary · Select multiple folders or change selections to move this chat.</small>
        {m.folders.map((f) => (
          <label key={f.id} className={s.row}>
            <input
              type="checkbox"
              disabled={entry.archived && f.hideArchive}
              checked={contains(f, entry)}
              onChange={() =>
                m.patch({
                  folders: m.folders.map((other) =>
                    other.id === f.id ? membership(f, entry, !contains(f, entry)) : other,
                  ),
                })
              }
            />
            {f.name}
            {entry.archived && f.hideArchive ? ' · Archive excluded' : ''}
          </label>
        ))}
        <button
          onClick={() => m.patch({ dialog: { kind: 'edit', folder: { ...blank(), ids: [d.id] } } })}
        >
          Create Folder
        </button>
        <button className={s.primary} onClick={close}>
          Done
        </button>
      </div>
    </Modal>
  );
}
