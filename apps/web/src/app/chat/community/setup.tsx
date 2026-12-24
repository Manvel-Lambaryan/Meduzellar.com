'use client';

import { useState, useRef, useEffect } from 'react';
import { Avatar } from '../avatar';
import { Icon, type IconName } from '../icons';
import { FloatingMenu, MenuItem } from '../live/floating-menu';
import { useMessenger } from '../live/messenger-state';
import { Modal } from '../live/modal';
import s from './community.module.css';

export type Kind = 'group' | 'channel';
export const memberRights = [
  'Send messages',
  'Send media',
  'Send files',
  'Send links',
  'Send voice messages',
  'Add members',
  'Pin messages',
  'Create polls',
  'Change group information',
  'Create invite links',
];
export const interactions = [
  'Enable reactions',
  'Enable comments',
  'Allow subscribers to share posts',
  'Allow join requests',
];
export const adminRights = {
  group: [
    'Manage group information',
    'Manage messages',
    'Manage members',
    'Invite members',
    'Restrict members',
    'Manage pinned messages',
    'Manage permissions',
  ],
  channel: [
    'Publish posts',
    'Edit posts',
    'Delete posts',
    'Manage subscribers',
    'Manage administrators',
    'Manage channel information',
    'Manage comments',
    'Pin posts',
  ],
};

export function Switches({
  items,
  values,
  update,
}: {
  items: string[];
  values: string[];
  update: (v: string[]) => void;
}) {
  return (
    <div className={s.switches}>
      {items.map((item) => (
        <label key={item}>
          {item}
          <input
            type="checkbox"
            role="switch"
            checked={values.includes(item)}
            onChange={(e) =>
              update(e.target.checked ? [...values, item] : values.filter((x) => x !== item))
            }
          />
        </label>
      ))}
    </div>
  );
}

type Contact = { id: string; name: string };
export function PeoplePicker({
  selected,
  select,
}: {
  selected: Contact[];
  select: (contacts: Contact[]) => void;
}) {
  const { conversations } = useMessenger();
  const [query, search] = useState('');
  const people = conversations
    .filter((c) => !c.blockedByMe && !c.archived && c.canSend)
    .map((c) => ({ id: c.peer.accountId, name: c.peer.displayName }));
  const matches = people.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  function remove(id: string) {
    select(selected.filter((p) => p.id !== id));
  }
  return (
    <>
      <label>
        Search recent contacts
        <input
          type="search"
          placeholder="Search by name"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <strong aria-live="polite">{selected.length} selected</strong>
      <div className={s.tools}>
        {selected.map((p) => (
          <button key={p.id} aria-label={'Remove ' + p.name} onClick={() => remove(p.id)}>
            {p.name}
            <Icon name="close" />
          </button>
        ))}
      </div>
      <div className={s.contacts}>
        {matches.map((p) => {
          const checked = selected.some((x) => x.id === p.id);
          return (
            <button
              key={p.id}
              aria-pressed={checked}
              onClick={() => (checked ? remove(p.id) : select([...selected, p]))}
            >
              <Avatar name={p.name} size="small" />
              {p.name}
              <Icon name={checked ? 'check' : 'plus'} />
            </button>
          );
        })}
        {!matches.length && (
          <p className={s.empty}>
            {people.length
              ? 'No matching contacts.'
              : 'No eligible contacts loaded. You can continue without selecting anyone.'}
          </p>
        )}
      </div>
    </>
  );
}
export const identity = {
  name: '',
  description: '',
  visibility: 'Private',
  handle: '',
  icon: 'team' as IconName,
};
export type Identity = typeof identity;
type Editor = { value: Identity; update: (v: Identity) => void; kind: Kind };
export function Details({ value, update, kind }: Editor) {
  return (
    <>
      <div className={s.identity}>
        <Avatar name={value.name} icon={value.icon} size="large" tone="violet" />
        <div>
          <strong>Choose a {kind} icon</strong>
          <div className={s.tools}>
            {(['team', 'community', 'layers', 'megaphone', 'sparkle'] as const).map((icon) => (
              <button
                key={icon}
                aria-label={icon + ' icon'}
                aria-pressed={icon === value.icon}
                onClick={() => update({ ...value, icon })}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <label>
        {kind === 'group' ? 'Group' : 'Channel'} name <small>{value.name.length}/64</small>
        <input
          required
          maxLength={64}
          value={value.name}
          placeholder="Enter a name"
          onChange={(e) => update({ ...value, name: e.target.value })}
        />
      </label>
      <label>
        Description <small>{value.description.length}/300</small>
        <textarea
          rows={3}
          maxLength={300}
          value={value.description}
          onChange={(e) => update({ ...value, description: e.target.value })}
        />
      </label>
    </>
  );
}
export const validHandle = (v: Identity) =>
  v.visibility !== 'Public' || /^[A-Za-z][A-Za-z0-9_]{3,29}$/.test(v.handle);
export function Visibility({ value, update, kind }: Editor) {
  return (
    <fieldset>
      <legend>{kind === 'group' ? 'Group' : 'Channel'} type</legend>
      <div className={s.split}>
        {['Private', 'Public'].map((x) => (
          <button
            aria-pressed={value.visibility === x}
            key={x}
            onClick={() => update({ ...value, visibility: x })}
          >
            <Icon name={x === 'Private' ? 'shield' : 'community'} />
            {x}
          </button>
        ))}
      </div>
      <p>
        {value.visibility === 'Private'
          ? 'Only invited people could join.'
          : 'Discoverable by name in search.'}
      </p>
      {kind === 'channel' && (
        <>
          {value.visibility === 'Public' && (
            <label>
              Public username
              <input
                autoComplete="off"
                maxLength={30}
                placeholder="channel_name"
                value={value.handle}
                aria-invalid={!validHandle(value)}
                onChange={(e) => update({ ...value, handle: e.target.value })}
              />
              <small>Start with a letter. Use 4–30 letters, digits or underscores.</small>
            </label>
          )}
          <p>Channel link · Unavailable. No name or link is reserved.</p>
        </>
      )}
    </fieldset>
  );
}

export function CreationEntry() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [kind, setKind] = useState<Kind | null>(null);
  function open(k: Kind) {
    setAnchor(null);
    setKind(k);
  }
  return (
    <>
      <button
        className={s.create}
        aria-label="Create group or channel"
        title="Create group or channel"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}
      >
        <Icon name="team" />
      </button>
      {anchor && (
        <FloatingMenu anchor={anchor} label="Create a community" onClose={() => setAnchor(null)}>
          <MenuItem icon="team" onClick={() => open('group')}>
            New Group
          </MenuItem>
          <MenuItem icon="megaphone" onClick={() => open('channel')}>
            New Channel
          </MenuItem>
        </FloatingMenu>
      )}
      {kind && <Wizard kind={kind} close={() => setKind(null)} />}
    </>
  );
}

function Wizard({ kind, close }: { kind: Kind; close: () => void }) {
  const group = kind === 'group';
  const [step, go] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (step) title.current?.focus();
  }, [step]);
  const [value, update] = useState<Identity>({ ...identity, icon: group ? 'team' : 'megaphone' });
  const [selected, select] = useState<Contact[]>([]);
  const [rights, setRights] = useState<string[]>([]);
  const [publisher, setPublisher] = useState('Owner only');
  const [discussion, setDiscussion] = useState(false);
  const [admins, setAdmins] = useState<string[]>([]);
  const steps = [
    'Information',
    group ? 'Members' : 'Visibility',
    group ? 'Permissions' : 'Publishing',
    'Review',
  ];
  const editor = { value, update, kind };
  const valid =
    step === 0 ? value.name.trim().length >= 2 : step !== 1 || group || validHandle(value);
  return (
    <Modal title={group ? 'New Group' : 'New Channel'} onClose={close} className={s.modal}>
      <div className={s.body} key={step}>
        <div className={s.notice}>Local preview · No {kind} or invitation will be created.</div>
        <div className={s.progress}>
          {steps.map((x, i) => (
            <span key={x} data-filled={i <= step} />
          ))}
        </div>
        <h3 aria-live="polite" tabIndex={-1} ref={title}>
          {step + 1} / 4 · {steps[step]}
        </h3>
        {step === 0 && (
          <>
            <Details {...editor} />
            {!valid && <small>Enter at least two non-space characters.</small>}
            {group && <Visibility {...editor} />}
          </>
        )}
        {step === 1 &&
          (group ? (
            <PeoplePicker selected={selected} select={select} />
          ) : (
            <Visibility {...editor} />
          ))}
        {step === 2 && (
          <>
            <Switches
              items={group ? memberRights : interactions}
              values={rights}
              update={setRights}
            />
            {!group && (
              <>
                <label>
                  Who can publish
                  <select value={publisher} onChange={(e) => setPublisher(e.target.value)}>
                    <option>Owner only</option>
                    <option>Owner and administrators</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={discussion}
                    onChange={(e) => setDiscussion(e.target.checked)}
                  />{' '}
                  Use a discussion group
                </label>
                <details>
                  <summary>Administrator permissions</summary>
                  <Switches items={adminRights.channel} values={admins} update={setAdmins} />
                </details>
              </>
            )}
          </>
        )}
        {step === 3 && (
          <>
            <div className={s.identity}>
              <Avatar name={value.name} icon={value.icon} size="large" />
              <div>
                <h3>{value.name.trim()}</h3>
                <p>
                  {value.visibility} {kind}{' '}
                  {!group && value.visibility === 'Public' ? '· @' + value.handle : ''}
                </p>
              </div>
            </div>
            <p>{value.description || 'No description'}</p>
            {group ? (
              <p>Selected members · {selected.map((x) => x.name).join(', ') || 'None'}</p>
            ) : (
              <>
                <p>Publishing · {publisher}</p>
                <p>Discussion group · {discussion ? 'Requested' : 'Off'}</p>
                <p>Administrator permissions · {admins.join(', ') || 'None'}</p>
              </>
            )}
            <p>Enabled permissions · {rights.join(', ') || 'None'}</p>
            <p className={s.empty}>
              Creation requires a connected {kind} service. Closing discards this draft.
            </p>
          </>
        )}
        <footer>
          <button onClick={close}>Cancel</button>
          {step > 0 && <button onClick={() => go(step - 1)}>Back</button>}
          {step === 3 ? (
            <button disabled>Create {kind}</button>
          ) : (
            <button className={s.primary} disabled={!valid} onClick={() => go(step + 1)}>
              Continue
            </button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
