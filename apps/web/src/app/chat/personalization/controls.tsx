import { useState } from 'react';
import Link from 'next/link';
import { FloatingMenu, MenuItem } from '../live/floating-menu';
import { Modal } from '../live/modal';
import { Icon } from '../icons';
import { membership, contains, type Manager } from '../folders/folder-state';
import { orders, defaults, switches, type ListState } from './list';
import s from './sidebar.module.css';

export function Controls({
  state,
  manager,
  resetWidth,
}: {
  state: ListState;
  manager: Manager;
  resetWidth: () => void;
}) {
  const [anchor, set] = useState<HTMLElement | null>(null);
  const [dialog, show] = useState<'Sort Chats' | 'Chat List Appearance' | 'Recently Opened' | null>(
    null,
  );
  const recent = state.recent.flatMap((id) =>
    manager.entries.filter((e) => e.chat.id === id && !e.archived),
  );
  const close = () => show(null);
  const { appearance: a, patch } = state;
  function change(value: Partial<typeof a>) {
    patch({ appearance: { ...a, ...value } });
  }
  return (
    <>
      <button
        type="button"
        className={s.manage}
        data-list-menu
        aria-label="Manage chat list"
        title="Manage chat list"
        aria-expanded={!!anchor}
        onClick={(e) => set(e.currentTarget)}
      >
        <Icon name="more" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} label="Manage chat list" onClose={() => set(null)}>
          <MenuItem
            icon="select"
            onClick={() => {
              set(null);
              patch({ selection: [] });
            }}
          >
            Select Chats
          </MenuItem>
          <MenuItem
            icon="sliders"
            onClick={() => {
              set(null);
              show('Sort Chats');
            }}
          >
            Sort Chats
          </MenuItem>
          <MenuItem
            icon="palette"
            onClick={() => {
              set(null);
              show('Chat List Appearance');
            }}
          >
            Chat List Appearance
          </MenuItem>
          {recent.length ? (
            <MenuItem
              icon="history"
              onClick={() => {
                set(null);
                show('Recently Opened');
              }}
            >
              Recently Opened
            </MenuItem>
          ) : null}
          <MenuItem
            icon="refresh"
            onClick={() => {
              set(null);
              resetWidth();
              patch({ appearance: defaults, sort: 'Default order', selection: null });
            }}
          >
            Reset Sidebar
          </MenuItem>
        </FloatingMenu>
      )}
      {dialog === 'Recently Opened' ? (
        <Modal title={dialog} onClose={close}>
          <div className={s.recent}>
            {recent.map(({ chat }) => (
              <Link
                key={chat.id}
                prefetch={false}
                href={'/chat/' + chat.id}
                scroll={false}
                onClick={close}
              >
                {chat.name}
              </Link>
            ))}
            <button type="button" onClick={() => state.patch({ recent: [] })}>
              Clear recent history
            </button>
          </div>
        </Modal>
      ) : dialog ? (
        <Modal title={dialog} onClose={close}>
          <div className={s.options}>
            {dialog === 'Sort Chats' ? (
              <>
                <small>
                  Pinned chats stay on top. Chats without an activity date follow dated chats.
                </small>
                {orders.map((order) => (
                  <label key={order}>
                    <input
                      type="radio"
                      name="chat-sort"
                      checked={state.sort === order}
                      onChange={() => patch({ sort: order })}
                    />
                    {order}
                  </label>
                ))}
              </>
            ) : (
              <>
                <label>
                  Layout density
                  <select value={a.density} onChange={(e) => change({ density: e.target.value })}>
                    {['Default', 'Compact', 'Comfortable'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Avatar size
                  <select
                    value={a.avatar}
                    onChange={(e) => change({ avatar: e.target.value as typeof a.avatar })}
                  >
                    {['Default', 'Small', 'Large'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                {(Object.keys(switches) as (keyof typeof switches)[]).map((key) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={a[key]}
                      onChange={() => change({ [key]: !a[key] })}
                    />
                    {switches[key]}
                  </label>
                ))}
              </>
            )}
            <footer>
              <button
                onClick={() =>
                  dialog === 'Sort Chats'
                    ? patch({ sort: 'Default order' })
                    : patch({ appearance: defaults })
                }
              >
                Reset to Default
              </button>
              <button onClick={close}>Done</button>
            </footer>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

export function Bulk({
  state,
  manager,
  visible,
}: {
  state: ListState;
  manager: Manager;
  visible: string[];
}) {
  const chosen = manager.entries.filter((e) => state.selection?.includes(e.chat.id));
  const [open, show] = useState(false);
  const ids = chosen.map((e) => e.chat.id);
  function finish() {
    show(false);
    state.patch({ selection: null });
  }
  function favorite(add: boolean) {
    const other = manager.favorites.filter((id) => !ids.includes(id));
    manager.patch({ favorites: add ? [...other, ...ids] : other });
    finish();
  }
  return (
    <div className={s.bulk}>
      <strong aria-live="polite">{ids.length} selected</strong>
      <button
        data-bulk-start
        aria-label="Select All Visible"
        title="Select All Visible"
        onClick={() => state.patch({ selection: [...new Set([...ids, ...visible])] })}
      >
        <Icon name="checks" />
      </button>
      <button
        aria-label="Deselect All"
        title="Deselect All"
        onClick={() => state.patch({ selection: [] })}
      >
        <Icon name="eraser" />
      </button>
      <button
        disabled={!ids.length}
        aria-label="Organize selected chats"
        title="Organize selected chats"
        onClick={() => show(true)}
      >
        <Icon name="briefcase" />
      </button>
      <button aria-label="Cancel Selection" title="Cancel Selection" onClick={finish}>
        <Icon name="close" />
      </button>
      {open && (
        <Modal title="Organize selected chats" onClose={() => show(false)}>
          <div className={s.options}>
            <small>{ids.length} selected · Temporary, not synced</small>
            <button disabled={!ids.length} onClick={() => favorite(true)}>
              Add to Favorites
            </button>
            <button
              disabled={!ids.some((id) => manager.favorites.includes(id))}
              onClick={() => favorite(false)}
            >
              Remove from Favorites
            </button>
            {!manager.folders.length && (
              <small>Create a folder in My Folders to organize these chats.</small>
            )}
            {manager.folders.map((f) => (
              <fieldset key={f.id}>
                <legend>{f.name}</legend>
                {f.hideArchive && chosen.some((e) => e.archived) && (
                  <small>This folder excludes archived chats.</small>
                )}
                {[true, false].map((add) => (
                  <button
                    key={String(add)}
                    disabled={
                      !chosen.some((e) => !(e.archived && f.hideArchive) && contains(f, e) !== add)
                    }
                    onClick={() => {
                      const updated = chosen.reduce(
                        (current, e) =>
                          e.archived && current.hideArchive ? current : membership(current, e, add),
                        f,
                      );
                      manager.patch({
                        folders: manager.folders.map((item) => (item.id === f.id ? updated : item)),
                      });
                      finish();
                    }}
                  >
                    {add ? 'Add to Folder' : 'Remove from Folder'}
                  </button>
                ))}
              </fieldset>
            ))}
            <button onClick={() => show(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
