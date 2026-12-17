'use client';

import { useState, type ReactNode } from 'react';
import { Avatar, ConversationAvatar } from '../avatar';
import { useChat } from '../chat-state';
import { Icon } from '../icons';
import { Modal } from '../live/modal';
import {
  canAddParticipant,
  canManageGroup,
  canPublish,
  plainText,
  subtitle,
  type GroupConversation,
  type ChannelConversation,
  type Person,
} from '../model';
import { Composer } from './composer';
import {
  adminRights,
  Details,
  identity,
  interactions,
  memberRights,
  PeoplePicker,
  Switches,
  Visibility,
  validHandle,
  type Identity,
} from './setup';
import s from './community.module.css';

type Space = GroupConversation | ChannelConversation;
export type Panel =
  | 'Information'
  | 'Manage'
  | 'Invitations'
  | 'Notifications'
  | 'Search'
  | 'Attachments'
  | 'Reply'
  | 'Forward'
  | 'Comments'
  | 'Post options'
  | 'Post composer';
const manages = (space: Space) =>
  space.kind === 'group' ? canManageGroup(space) : canPublish(space);
const invites = (space: Space) =>
  space.kind === 'group' ? canAddParticipant(space) : canPublish(space);

function Confirm({ action, children }: { action: string; children: ReactNode }) {
  const [open, show] = useState(false);
  return (
    <>
      <button className={s.danger} onClick={() => show(true)}>
        {action}
      </button>
      {open && (
        <Modal title={action + '?'} onClose={() => show(false)} className={s.modal}>
          <div className={s.body}>
            <p>{children}</p>
            <div className={s.notice}>Preview only · This action is unavailable.</div>
            <footer>
              <button data-first-focus onClick={() => show(false)}>
                Cancel
              </button>
              <button disabled>{action}</button>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
function Select({ label, items }: { label: string; items: string[] }) {
  return (
    <label>
      {label}
      <select>
        {items.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function Invitations({ space }: { space: Space }) {
  const [people, select] = useState<Person[]>([]);
  return (
    <>
      <h3>Invite {space.kind === 'group' ? 'members' : 'subscribers'}</h3>
      <PeoplePicker selected={people} select={select} />
      <button disabled>Send invitations · unavailable</button>
      <fieldset>
        <legend>Invite links</legend>
        <p>No link available</p>
        <div className={s.split}>
          <Select label="Expiration" items={['No expiry', '1 hour', '1 day', '7 days']} />
          <Select label="Usage limit" items={['Unlimited', '1 use', '10 uses', '100 uses']} />
        </div>
        <label>
          <input type="checkbox" /> Require join approval
        </label>
        <div className={s.tools}>
          <button disabled>
            <Icon name="copy" />
            Copy link
          </button>
          <Confirm action="Revoke link">
            People would no longer be able to use this invitation.
          </Confirm>
        </div>
      </fieldset>
      <h3>Pending join requests</h3>
      <p className={s.empty}>No request data available.</p>
    </>
  );
}

function Directory({ space, admins = false }: { space: Space; admins?: boolean }) {
  const [role, filter] = useState('All roles');
  const [query, search] = useState('');
  const [person, inspect] = useState<Person | null>(null);
  const [adding, add] = useState(false);
  const group = space.kind === 'group';
  const noun = admins ? 'administrator' : group ? 'member' : 'subscriber';
  const manager = manages(space);
  const people = group && !admins ? space.members : [];
  const rows = people.filter(
    (p) =>
      p.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      ['All roles', 'Member'].includes(role),
  );
  return (
    <>
      <div className={s.split}>
        <label>
          Search {noun}s
          <input type="search" value={query} onChange={(e) => search(e.target.value)} />
        </label>
        <label>
          Role filter
          <select value={role} onChange={(e) => filter(e.target.value)}>
            {['All roles', 'Owner', 'Administrator', group ? 'Member' : 'Subscriber'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
      </div>
      {rows.map((p) => (
        <button className={s.person} key={p.id} onClick={() => inspect(p)}>
          <Avatar name={p.name} size="small" />
          {p.name}
          <small>Sample member</small>
          <Icon name="info" />
        </button>
      ))}
      {!rows.length && (
        <p className={s.empty}>
          {people.length ? 'No matching sample members.' : 'No ' + noun + ' records available.'}
        </p>
      )}
      {(admins ? manager : invites(space)) && (
        <button aria-expanded={adding} onClick={() => add(!adding)}>
          <Icon name="userPlus" />
          {admins ? 'Add administrator' : group ? 'Add members' : 'Invite subscribers'}
        </button>
      )}
      {adding && <CandidateList />}
      {manager && (
        <details>
          <summary>Manage {noun}s</summary>
          <div className={s.section}>
            {group && (
              <>
                <button disabled>Promote to administrator</button>
                <button disabled>Demote administrator</button>
                <Select
                  label="Restrict member"
                  items={['No restriction', 'Read only', 'No media', 'No invitations']}
                />
              </>
            )}
            <Confirm action={'Remove ' + noun}>
              The selected person would lose this role. No real member is selected.
            </Confirm>
          </div>
        </details>
      )}
      {person && (
        <Modal title="Member details" onClose={() => inspect(null)} className={s.modal}>
          <div className={s.body}>
            <div className={s.identity}>
              <Avatar name={person.name} />
              <strong>{person.name}</strong>
            </div>
            <p>Sample member · No live presence or verified role information.</p>
            {manager && (
              <>
                <Select label="Role preview" items={['Member', 'Administrator']} />
                <Select label="Restrictions" items={['None', 'Read only', 'No files']} />
                <Confirm action="Remove member">
                  This would remove the selected member from the group.
                </Confirm>
              </>
            )}
            <button onClick={() => inspect(null)}>Close details</button>
          </div>
        </Modal>
      )}
    </>
  );
}
function CandidateList() {
  const [people, select] = useState<Person[]>([]);
  return (
    <>
      <PeoplePicker selected={people} select={select} />
      <button disabled>Apply selection · unavailable</button>
    </>
  );
}

function Administration({ space }: { space: Space }) {
  const group = space.kind === 'group';
  const [value, update] = useState<Identity>({
    ...identity,
    name: space.name,
    icon: group ? 'team' : 'megaphone',
  });
  const [permissions, configure] = useState<string[]>([]);
  const [admins, grant] = useState<string[]>([]);
  const [edit, show] = useState(false);
  return (
    <>
      <button aria-expanded={edit} onClick={() => show(!edit)}>
        <Icon name="edit" />
        Edit {space.kind}
      </button>
      {edit && (
        <fieldset>
          <legend>General settings</legend>
          <Details kind={space.kind} value={value} update={update} />
          <Visibility kind={space.kind} value={value} update={update} />
          {(!group && !validHandle(value)) || value.name.trim().length < 2 ? (
            <p>Check the name and public username.</p>
          ) : null}
          <button disabled>Save changes · unavailable</button>
        </fieldset>
      )}
      <details>
        <summary>{group ? 'Manage members' : 'Manage subscribers'}</summary>
        <div className={s.section}>
          <Directory space={space} />
        </div>
      </details>
      <details>
        <summary>Manage administrators</summary>
        <div className={s.section}>
          <Directory space={space} admins />
        </div>
      </details>
      <details>
        <summary>{group ? 'Group permissions' : 'Channel interactions'}</summary>
        <div className={s.section}>
          <Switches
            items={group ? memberRights : interactions}
            values={permissions}
            update={configure}
          />
          {group ? (
            <>
              <Select
                label="Slow mode"
                items={['Off', '10 seconds', '30 seconds', '1 minute', '5 minutes']}
              />
              <Select
                label="Message retention"
                items={['Keep messages', '7 days', '30 days', '90 days']}
              />
            </>
          ) : (
            <Select label="Discussion group" items={['None', 'Request a linked group']} />
          )}
        </div>
      </details>
      <details>
        <summary>Administrator permissions</summary>
        <div className={s.section}>
          <p>Role matrix · Illustrative controls only</p>
          <div className={s.matrix}>
            {adminRights[space.kind].map((right) => (
              <label key={right}>
                {right}
                <input
                  type="checkbox"
                  checked={admins.includes(right)}
                  onChange={(e) =>
                    grant(e.target.checked ? [...admins, right] : admins.filter((r) => r !== right))
                  }
                />
              </label>
            ))}
          </div>
        </div>
      </details>
      <details>
        <summary>Invite links & join approval</summary>
        <div className={s.section}>
          <Invitations space={space} />
        </div>
      </details>
      <details>
        <summary>{group ? 'Group activity' : 'Channel statistics'}</summary>
        <div className={s.section}>
          {group ? (
            <p className={s.empty}>No activity records available.</p>
          ) : (
            ['Subscriber growth', 'Post views', 'Engagement', 'Reactions', 'Reach'].map((x) => (
              <div className={s.stat} key={x}>
                {x}
                <small>Unavailable</small>
              </div>
            ))
          )}
        </div>
      </details>
      {space.role === 'owner' && (
        <fieldset>
          <legend>Danger zone</legend>
          <Confirm action="Transfer ownership">
            The chosen administrator would become the new owner.
          </Confirm>
          <Confirm action={'Delete ' + space.kind}>
            This would remove the space and its shared content for everyone.
          </Confirm>
        </fieldset>
      )}
    </>
  );
}

function Library({ space }: { space: Space }) {
  const group = space.kind === 'group';
  const [tab, choose] = useState('Shared media');
  const pinned = group ? 'Pinned messages' : 'Pinned posts';
  const items = group ? space.messages : space.publications;
  return (
    <>
      <div className={s.tools}>
        {[
          'Shared media',
          'Shared files',
          'Shared links',
          ...(group ? ['Voice messages'] : []),
          pinned,
        ].map((x) => (
          <button key={x} aria-pressed={x === tab} onClick={() => choose(x)}>
            {x}
          </button>
        ))}
      </div>
      {tab === pinned && items[0] ? (
        <blockquote>Sample pin · {plainText(items[0].blocks)}</blockquote>
      ) : tab === 'Shared media' && !group && space.publications.some((p) => p.media) ? (
        space.publications
          .filter((p) => p.media)
          .map((p) => (
            <p key={p.id}>
              <Icon name="image" /> {p.media?.alt}
            </p>
          ))
      ) : (
        <p className={s.empty}>No {tab.toLowerCase()} available.</p>
      )}
    </>
  );
}
function SearchPosts({ space }: { space: ChannelConversation }) {
  const [q, set] = useState('');
  const found = space.publications.filter((x) =>
    (x.title + ' ' + plainText(x.blocks)).toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <label>
        Search sample posts
        <input data-first-focus type="search" value={q} onChange={(e) => set(e.target.value)} />
      </label>
      {found.length ? (
        found.map((x) => (
          <blockquote key={x.id}>
            {x.title} {plainText(x.blocks)}
          </blockquote>
        ))
      ) : (
        <p>No matching posts.</p>
      )}
    </>
  );
}

export function CommunityDialog({
  space,
  initial,
  close,
  text = '',
}: {
  space: Space;
  initial: Panel;
  close: () => void;
  text?: string;
}) {
  const [page, go] = useState(initial);
  const [edit, setEdit] = useState<'Edit post' | 'Schedule post' | null>(null);
  const { toggleSubscription } = useChat();
  const group = space.kind === 'group';
  const manager = manages(space);
  const title =
    page === 'Information'
      ? group
        ? 'Group information'
        : 'Channel information'
      : page === 'Manage'
        ? group
          ? 'Manage group'
          : 'Manage channel'
        : (edit ?? page);
  return (
    <Modal title={title} onClose={close} className={s.modal}>
      <div key={page} className={s.body}>
        <div className={s.notice}>
          Sample {space.kind} · Local preview only. Nothing is sent or saved.
        </div>
        {page === 'Information' && (
          <>
            <div className={s.identity}>
              <ConversationAvatar conversation={space} size="large" />
              <div>
                <h3>{space.name}</h3>
                <p>
                  {subtitle(space).text} · {space.role === 'admin' ? 'Administrator' : space.role}
                </p>
              </div>
            </div>
            <p>Description · Unavailable</p>
            <p>Latest activity · {space.preview}</p>
            <p>Visibility · Unavailable{group ? '' : ' · Username and channel link unavailable'}</p>
            <div className={s.tools}>
              {manager && (
                <button className={s.primary} onClick={() => go('Manage')}>
                  <Icon name="settings" />
                  Manage {space.kind}
                </button>
              )}
              {invites(space) && (
                <button onClick={() => go('Invitations')}>
                  <Icon name="userPlus" />
                  Invite {group ? 'members' : 'subscribers'}
                </button>
              )}
              <button onClick={() => go('Notifications')}>
                <Icon name="bell" />
                Notifications
              </button>
              {!group && manager && (
                <button onClick={() => go('Post composer')}>Compose post</button>
              )}
              {!group && !manager && (
                <button onClick={() => toggleSubscription(space.id)}>
                  {space.subscribed ? 'Unsubscribe' : 'Subscribe'} · preview
                </button>
              )}
            </div>
            <details>
              <summary>{group ? 'Members' : 'Subscribers'}</summary>
              <div className={s.section}>
                <Directory space={space} />
              </div>
            </details>
            <details>
              <summary>Administrators</summary>
              <div className={s.section}>
                <Directory space={space} admins />
              </div>
            </details>
            {!group && (
              <details>
                <summary>Discussion group</summary>
                <p>
                  {space.discussion ? 'Sample comments enabled.' : 'Comments disabled.'} No linked
                  group available.
                </p>
              </details>
            )}
            <Library space={space} />
            <Confirm action={'Leave ' + space.kind}>
              You would stop receiving updates from this {space.kind}.
            </Confirm>
          </>
        )}
        {page === 'Manage' && manager && <Administration space={space} />}
        {page === 'Invitations' && invites(space) && <Invitations space={space} />}
        {page === 'Notifications' && (
          <>
            <Select
              label="Notification preferences"
              items={['All updates', 'Mentions only', 'Muted']}
            />
            <label>
              <input type="checkbox" /> Show previews
            </label>
          </>
        )}
        {page === 'Search' && !group && <SearchPosts space={space} />}
        {page === 'Forward' && (
          <>
            <blockquote>{text}</blockquote>
            <p>Forwarding is unavailable. No conversation is selected.</p>
            <button disabled>Forward</button>
          </>
        )}
        {page === 'Comments' && !group && (
          <>
            <blockquote>{text}</blockquote>
            <p className={s.empty}>No comments available.</p>
            {space.discussion ? (
              <label>
                Comment draft
                <textarea maxLength={1000} />
              </label>
            ) : (
              <p>Comments are disabled for this sample channel.</p>
            )}
            <button disabled>Send comment</button>
          </>
        )}
        {page === 'Post options' && !group && manager && !edit && (
          <>
            <blockquote>{text}</blockquote>
            <button onClick={() => setEdit('Edit post')}>Edit post</button>
            <button onClick={() => setEdit('Schedule post')}>Schedule post</button>
            <button disabled>Pin post · unavailable</button>
            <Confirm action="Delete post">
              The selected post would be removed for all subscribers.
            </Confirm>
          </>
        )}
        {((page === 'Post options' && edit && manager) ||
          (page === 'Post composer' && !group && manager) ||
          (page === 'Attachments' && (group || manager)) ||
          (page === 'Reply' && group)) && (
          <Composer
            channel={!group}
            initial={edit || page === 'Attachments' ? text : ''}
            schedule={edit === 'Schedule post'}
            quote={page === 'Reply' ? text : undefined}
          />
        )}
        <footer>
          {initial === 'Information' && page !== initial && (
            <button onClick={() => go(initial)}>Back</button>
          )}
          <button onClick={close}>Cancel</button>
        </footer>
      </div>
    </Modal>
  );
}
export function CommunityTool({
  space,
  panel,
  text = '',
  children,
}: {
  space: Space;
  panel: Panel;
  text?: string;
  children: ReactNode;
}) {
  const [open, show] = useState(false);
  return (
    <>
      <button className={s.tool} type="button" aria-haspopup="dialog" onClick={() => show(true)}>
        {children}
      </button>
      {open && (
        <CommunityDialog space={space} initial={panel} text={text} close={() => show(false)} />
      )}
    </>
  );
}
export function PreviewBar({ space, children }: { space: Space; children: ReactNode }) {
  const first = space.kind === 'group' ? space.messages[0] : space.publications[0];
  return (
    <div className={s.bar}>
      {children}
      <div>
        <CommunityTool space={space} panel="Information">
          <Icon name="info" />
          {space.kind === 'group' ? 'Group info' : 'Channel info'}
        </CommunityTool>
        {first && (
          <CommunityTool space={space} panel="Information">
            <Icon name="pin" />
            Sample pin · {plainText(first.blocks).slice(0, 35)}
          </CommunityTool>
        )}
        {space.kind === 'channel' && canPublish(space) && (
          <CommunityTool space={space} panel="Post composer">
            <Icon name="edit" />
            Compose post
          </CommunityTool>
        )}
      </div>
    </div>
  );
}
