import { useState } from 'react';
import { usePreview } from '../chat-state';
import { fixtureConversations } from '../fixtures';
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

export function FolderFilters({ m, reset }: { m: Manager; reset: () => void }) {
  const [anchor, set] = useState<HTMLElement | null>(null);
  const preview = usePreview();
  const [q, search] = useState('');
  const close = () => set(null);
  function choose(id: string) {
    close();
    preview?.select(null);
    reset();
    m.select(id);
  }
  const folders = m.folders.filter((f) =>
    f.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
  );
  return (
    <div className={s.panel}>
      <div className={s.row}>
        <button
          aria-expanded={!!anchor}
          aria-pressed={!!m.active && !m.selected}
          onClick={(e) => set(e.currentTarget)}
        >
          <Icon name="sliders" />
          Filters
          <Icon name="chevronDown" />
        </button>
        <button
          className={s.grow}
          aria-expanded={m.open}
          onClick={() => {
            if (m.open && preview?.active) preview.select(null);
            m.patch({ open: !m.open });
            search('');
          }}
        >
          <Glyph icon="Folder" color="Sapphire" />
          My Folders
          <Icon name="chevronDown" />
        </button>
        <button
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
      {anchor && (
        <FloatingMenu anchor={anchor} label="More filters" onClose={close}>
          <MenuItem icon="unread" onClick={() => choose('unread')}>
            Unread · {m.unread.length}
          </MenuItem>
          <MenuItem icon="briefcase" onClick={() => choose('favorites')}>
            ★ Favorites · {m.starred.length}
          </MenuItem>
          <MenuItem
            icon="archive"
            onClick={() => {
              close();
              m.patch({ dialog: { kind: 'saved' } });
            }}
          >
            Saved Messages · Preview
          </MenuItem>
        </FloatingMenu>
      )}
      {m.open && (
        <div className={s.folders}>
          {preview && 'meduzellar preview'.includes(q.trim().toLowerCase()) && (
            <div className={s.row}>
              <button
                className={s.grow}
                aria-pressed={preview.active}
                onClick={() => {
                  reset();
                  m.select('');
                  preview.select(preview.active ? null : '');
                }}
              >
                <Glyph icon="Folder" color="Sapphire" />
                <span>Meduzellar Preview</span>
                <small>{fixtureConversations.length}</small>
              </button>
            </div>
          )}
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
          {!folders.length && q && !'meduzellar preview'.includes(q.trim().toLowerCase()) && (
            <p>No matching folders</p>
          )}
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
