import { useState } from 'react';
import { usePreview } from '../chat-state';
import { Icon } from '../icons';
import { FloatingMenu, MenuItem } from '../live/floating-menu';
import { blank, contains, toggle, type Manager, type Folder } from './folder-state';
import { Glyph } from './folder-dialog';
import s from './folders.module.css';

export function OrganizationActions({
  m,
  id,
  close,
}: {
  m: Manager;
  id: string;
  close: () => void;
}) {
  const starred = m.favorites.includes(id);
  const e = m.entries.find((entry) => entry.chat.id === id);
  const member = e && m.folders.some((f) => contains(f, e));
  return (
    <>
      <MenuItem
        icon={starred ? 'check' : 'plus'}
        onClick={() => {
          close();
          m.patch({ favorites: toggle(m.favorites, id) });
        }}
      >
        {starred ? 'Remove from Favorites' : 'Add to Favorites'}
      </MenuItem>
      <MenuItem
        icon="briefcase"
        onClick={() => {
          close();
          m.patch({ dialog: { kind: 'assign', id } });
        }}
      >
        {member ? 'Add to Folder / Remove from Folder' : 'Add to Folder'}
      </MenuItem>
    </>
  );
}
function FolderRow({ m, f, choose }: { m: Manager; f: Folder; choose: (id: string) => void }) {
  const [anchor, set] = useState<HTMLElement | null>(null);
  const entries = m.entries.filter((e) => contains(f, e));
  const close = () => set(null);
  return (
    <div className={s.row}>
      <button
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('application/x-mdz-folder', f.id);
        }}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('application/x-mdz-folder')) event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          const source = m.folders.findIndex(
            (folder) => folder.id === event.dataTransfer.getData('application/x-mdz-folder'),
          );
          const target = m.folders.indexOf(f);
          if (source < 0 || source === target) return;
          const folders = [...m.folders];
          folders.splice(source, 1);
          folders.splice(target, 0, m.folders[source]!);
          m.patch({ folders });
        }}
        className={s.grow}
        aria-pressed={m.active === f.id}
        onClick={() => choose(f.id)}
      >
        <Glyph {...f} />
        <span>{f.name}</span>
        <small>
          {entries.length} · {entries.filter((e) => e.unread).length} unread
        </small>
      </button>
      <button
        aria-label={'Manage ' + f.name}
        aria-expanded={!!anchor}
        onClick={(e) => set(e.currentTarget)}
      >
        <Icon name="more" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} label={'Manage ' + f.name} onClose={close}>
          {[
            ['Rename Folder', ''],
            ['Change Icon', 'Icon'],
            ['Change Color', 'Color'],
            ['Edit Conversations', 'Chats'],
          ].map(([title, focus]) => (
            <MenuItem
              key={title}
              icon="edit"
              onClick={() => {
                close();
                m.patch({ dialog: { kind: 'edit', folder: f, focus: focus || '' } });
              }}
            >
              {title}
            </MenuItem>
          ))}
          <MenuItem
            icon="sliders"
            onClick={() => {
              close();
              m.patch({ dialog: { kind: 'order', folder: f } });
            }}
          >
            Reorder Folder
          </MenuItem>
          <MenuItem
            icon="trash"
            danger
            onClick={() => {
              close();
              m.patch({ dialog: { kind: 'delete', folder: f } });
            }}
          >
            Delete Folder
          </MenuItem>
        </FloatingMenu>
      )}
    </div>
  );
}

/** The chips under the search: unread, the sample folder, the archive and the folders. */
export function FolderChips({
  m,
  reset,
  archive,
  onArchive,
  tools,
}: {
  m: Manager;
  reset: () => void;
  /** The archive is on screen. */
  archive: boolean;
  onArchive: () => void;
  tools?: React.ReactNode;
}) {
  const preview = usePreview();
  const unread = m.active === 'unread';
  return (
    <div
      className={s.chips}
      data-chat-arrows
      data-chat-filters
      role="group"
      aria-label="Chat lists"
      // A mouse wheel reaches the chips past the edge too.
      onWheel={(event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX))
          event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      <button
        type="button"
        aria-pressed={unread}
        onClick={() => {
          preview?.select(null);
          reset();
          m.select(unread ? '' : 'unread');
        }}
      >
        Unread
      </button>
      {preview && (
        <button
          type="button"
          aria-pressed={preview.active}
          onClick={() => {
            reset();
            m.select('');
            preview.select(preview.active ? null : '');
          }}
        >
          <Icon name="folder" />
          Meduzellar Preview
        </button>
      )}
      <button type="button" aria-pressed={archive} data-testid="archive-toggle" onClick={onArchive}>
        <Icon name="archive" />
        Archived
      </button>
      <button
        type="button"
        aria-expanded={m.open}
        onClick={() => {
          m.patch({ open: !m.open });
        }}
      >
        My Folders
        <Icon name="chevronDown" />
      </button>
      {tools}
    </div>
  );
}

/** The person's own folders, favorites and saved messages, and what is filtered right now. */
export function FolderFilters({ m, reset }: { m: Manager; reset: () => void }) {
  const preview = usePreview();
  const [q, search] = useState('');
  function choose(id: string) {
    preview?.select(null);
    reset();
    m.select(id);
  }
  const folders = m.folders.filter((f) =>
    f.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  );
  if (!m.open && !m.active) return null;
  return (
    <div className={s.panel}>
      {m.open && (
        <div className={s.folders}>
          <div className={s.row}>
            <button type="button" onClick={() => choose('favorites')}>
              ★ Favorites · {m.starred.length}
            </button>
            <button type="button" onClick={() => m.patch({ dialog: { kind: 'saved' } })}>
              Saved Messages · Preview
            </button>
            <button
              type="button"
              title="Create Folder"
              aria-label="Create Folder"
              onClick={() => {
                search('');
                m.patch({ dialog: { kind: 'edit', folder: blank() } });
              }}
            >
              <Icon name="plus" />
            </button>
          </div>
          <small>Temporary · Not synced</small>
          {m.folders.length > 0 ? (
            <input
              type="search"
              aria-label="Search folders"
              placeholder="Search folders"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          ) : (
            <p>No custom folders yet. Use + to create one.</p>
          )}
          {folders.map((f) => (
            <FolderRow key={f.id} m={m} f={f} choose={choose} />
          ))}
          {!folders.length && q && <p>No matching folders</p>}
        </div>
      )}
      {m.active && (
        <div className={s.row}>
          <button className={s.grow} aria-label="Clear filter" onClick={() => choose('')}>
            <span>{m.selected?.name ?? (m.active === 'unread' ? 'Unread' : 'Favorites')}</span>
            <Icon name="close" />
          </button>
          <input
            className={s.grow}
            aria-label="Search within selection"
            type="search"
            value={m.query}
            placeholder="Search here"
            onChange={(e) => m.patch({ query: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}
