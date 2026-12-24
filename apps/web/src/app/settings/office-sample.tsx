'use client';

/**
 * The organization screens of the approved design (PDF 12.1–12.7) for the preview account.
 * Signed-in accounts keep the live Office cards of ./office.tsx.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMe } from '../../components/shell/account';
import { AppShell, BackLink } from '../../components/shell/app-shell';
import { BarChart } from '../../components/shell/bar-chart';
import { Icon } from '../../components/shell/icons';
import { Stats } from '../../components/shell/stats';
import {
  Avatar,
  BottomBar,
  Button,
  Count,
  Crumbs,
  Dialog,
  Field,
  LinkButton,
  Select,
  Tabs,
  Tag,
  cx,
  ui,
} from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import {
  applicationsPerWeek,
  createOrganization,
  initialsFor,
  memberships,
  organization,
  permissions,
  recentActivity,
  removeMember,
  roles,
  setRole,
  type Member,
  type Role,
} from '../../demo/organization';
import { recruiting } from '../../demo/recruiting';
import { InviteDialog } from './organization';
import o from './office.module.css';

const settings = (screen: string) => `/settings#office/${screen}`;

function Head({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <header className={o.head}>
      <div>
        <h1 className={ui.deskOnly}>{title}</h1>
        <p>{text}</p>
      </div>
      {children}
    </header>
  );
}

/* ---- 12.1 Workspaces ---- */

function useWorkspaces() {
  const me = useMe();
  const org = organization.use();
  const name = me === 'loading' ? '' : (me.name ?? 'Your account');
  const items = [
    {
      id: 'personal',
      name,
      role: 'Personal',
      initials: me === 'loading' ? '' : me.initials,
      tone: 'blue',
      overview: false,
    },
    ...[...memberships, ...org.created].map((item) => ({
      id: item.id,
      name: item.id === 'kestrel' ? org.name : item.name,
      role: item.role as string,
      initials: item.initials,
      tone: item.tone,
      overview: item.id === 'kestrel',
    })),
  ];
  const current = items.find((item) => item.id === org.current) ?? items[0]!;
  return { items, current };
}

function switchTo(id: string, name: string) {
  organization.set({ current: id });
  toast(`You are now working as ${name}.`);
}

function SwitchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items, current } = useWorkspaces();
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = items.find((item) => item.id === (picked ?? current.id)) ?? current;
  const close = () => {
    setPicked(null);
    onClose();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Switch workspace"
      footer={
        <>
          <Button size="md" onClick={close}>
            Cancel
          </Button>
          <Button
            size="md"
            kind="primary"
            disabled={chosen.id === current.id}
            onClick={() => {
              switchTo(chosen.id, chosen.name);
              close();
            }}
          >
            Switch
          </Button>
        </>
      }
    >
      <fieldset className={o.choices}>
        <legend className={o.unseen}>Workspace</legend>
        {items.map((item) => (
          <label key={item.id}>
            <input
              type="radio"
              name="workspace"
              checked={chosen.id === item.id}
              onChange={() => setPicked(item.id)}
            />
            <Avatar face={{ initials: item.initials, tone: item.tone }} size={32} square />
            <span>
              <strong>{item.name}</strong>
              <span>{item.id === current.id ? `${item.role}, current` : item.role}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}

function Workspaces() {
  const { items, current } = useWorkspaces();
  const [switching, setSwitching] = useState(false);
  const create = (
    <LinkButton size="lg" kind="primary" icon="plus" href={settings('create')}>
      Create organization
    </LinkButton>
  );
  return (
    <AppShell title="Workspaces" back="/settings" bare>
      <div className={o.page}>
        <Crumbs
          className={o.crumbs}
          items={[{ label: 'Settings', href: '/settings' }, { label: 'Workspaces' }]}
        />
        <Head
          title="Workspaces"
          text="Your personal context and the organizations you belong to. Access is checked each time you switch."
        >
          <div className={cx(o.actions, ui.deskOnly)}>
            <Button size="lg" icon="people" onClick={() => setSwitching(true)}>
              Switch workspace
            </Button>
            {create}
          </div>
        </Head>
        <ul className={o.workspaces} aria-label="Workspaces">
          {items.map((item) => (
            <li key={item.id}>
              <Avatar face={{ initials: item.initials, tone: item.tone }} size={40} square />
              <div>
                <strong>{item.name}</strong>
                <span>{item.role}</span>
                {item.overview && (
                  <a className={cx(o.openPhone, ui.phoneOnly)} href={settings('overview')}>
                    Open overview <Icon name="chevronRight" size={14} />
                  </a>
                )}
              </div>
              {item.id === current.id ? (
                <Tag tone="ok" className={o.currentTag}>
                  Current
                </Tag>
              ) : (
                <Button className={o.switch} onClick={() => switchTo(item.id, item.name)}>
                  Switch
                </Button>
              )}
              <span className={cx(o.open, ui.deskOnly)}>
                {item.overview && (
                  <a href={settings('overview')}>
                    Open <Icon name="chevronRight" size={14} />
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
        <p className={o.working}>You are working as {current.name}.</p>
      </div>
      <BottomBar>{create}</BottomBar>
      <SwitchDialog open={switching} onClose={() => setSwitching(false)} />
    </AppShell>
  );
}

/* ---- 12.2 Organization overview ---- */

function Overview() {
  const org = organization.use();
  const { roles: jobs } = recruiting.use();
  const router = useRouter();
  const invited = org.members.filter((member) => member.status === 'Invited').length;
  const pending =
    invited === 0
      ? 'No invitations pending'
      : `${invited} invitation${invited === 1 ? '' : 's'} pending`;
  const open = jobs.filter((job) => job.company === 'kestrel-studio' && job.status === 'Published');
  const createJob = () => {
    recruiting.set({ company: 'kestrel-studio' });
    router.push('/jobs/recruiting/new');
  };
  const actions = (
    <>
      <LinkButton size="lg" icon="gear" href={settings('profile')}>
        Manage
      </LinkButton>
      <Button size="lg" kind="primary" icon="plus" onClick={createJob}>
        Create job
      </Button>
    </>
  );
  return (
    <AppShell active="jobs" title={org.name} back={settings('workspaces')} bare>
      <div className={o.page}>
        <Crumbs
          className={o.crumbs}
          items={[{ label: 'Workspaces', href: settings('workspaces') }, { label: org.name }]}
        />
        <Head
          title={org.name}
          text="Organization overview. You are the Owner. Figures are demonstration data."
        >
          <div className={cx(o.actions, ui.deskOnly)}>{actions}</div>
        </Head>
        <div className={cx(o.phoneActions, ui.phoneOnly)}>{actions}</div>
        <Stats
          label={`${org.name} in figures`}
          items={[
            {
              name: 'Members',
              value: org.members.length,
              note: pending,
              short: `Members, ${pending.toLowerCase()}`,
            },
            {
              name: 'Open jobs',
              value: 3,
              note: '14 new applicants',
              short: 'Open jobs, 14 new applicants',
            },
            { name: 'Messages', value: 27, note: 'this week', short: 'Messages this week' },
            {
              name: 'Profile views',
              value: 312,
              note: 'last 30 days',
              short: 'Profile views, 30 days',
            },
          ]}
        />
        <div className={o.overview}>
          <section aria-labelledby="applications">
            <div className={o.chartHead}>
              <h2 id="applications">Applications per week</h2>
              <Tag className={o.demo}>Demo data</Tag>
            </div>
            <BarChart
              className={o.chart}
              data={applicationsPerWeek}
              max={40}
              step={10}
              title="Applications per week"
              unit="applications"
              desk={{ left: 28, right: 0, top: 8, height: 150, bottom: 24, bar: 24 }}
              phone={{ left: 35, right: 24, top: 29, height: 129, bottom: 29, bar: 20 }}
            />
          </section>
          <section aria-labelledby="open-roles">
            <h2 id="open-roles">Open roles</h2>
            <ul className={o.roleList}>
              {open.map((job) => (
                <li key={job.id}>
                  <Link href={`/jobs/recruiting/applicants?role=${job.id}`}>
                    <span>
                      <strong>{job.title}</strong>
                      <span>
                        {job.applicants} applicant{job.applicants === 1 ? '' : 's'}
                      </span>
                    </span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className={o.activity} aria-labelledby="recent">
          <h2 id="recent">Recent activity</h2>
          <ul>
            {recentActivity.map((entry) => (
              <li key={entry.text}>
                <strong>{entry.text}</strong>
                <span>{entry.when}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AppShell>
  );
}

/* ---- 12.3–12.6 Organization settings ---- */

type Tab = 'profile' | 'members' | 'roles' | 'invitations';
const types = ['Company', 'Agency', 'Nonprofit', 'Education'];

function ProfileTab() {
  const org = organization.use();
  const saved = {
    name: org.name,
    type: org.type,
    website: org.website,
    location: org.location,
  };
  const [draft, setDraft] = useState<Partial<typeof saved>>({});
  const [problem, setProblem] = useState<{ name?: string; website?: string }>({});
  const [logo, setLogo] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const values = { ...saved, ...draft };
  const change = (key: keyof typeof saved) => (value: string) =>
    setDraft({ ...draft, [key]: value });
  useEffect(() => () => void (logo && URL.revokeObjectURL(logo)), [logo]);

  function save(event: FormEvent) {
    event.preventDefault();
    const name = values.name.trim();
    const website = values.website.trim();
    const next = {
      ...(name.length < 2 ? { name: 'Enter the organization’s name.' } : {}),
      ...(website && !/^https?:\/\/\S+\.\S+/.test(website)
        ? { website: 'Start the address with https://' }
        : {}),
    };
    setProblem(next);
    if (Object.keys(next).length) return;
    organization.set({ ...values, name, website, location: values.location.trim() });
    setDraft({});
    toast('Saved in this preview.');
  }

  return (
    <>
      <div className={o.logo}>
        {logo ? (
          <span className={o.picture} style={{ backgroundImage: `url(${logo})` }} />
        ) : (
          <Avatar face={{ initials: initialsFor(org.name), tone: 'kestrel' }} size={56} square />
        )}
        <Button className={o.changeLogo} onClick={() => file.current?.click()}>
          Change logo
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className={o.unseen}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = '';
            if (!chosen) return;
            setLogo(URL.createObjectURL(chosen));
            toast('Shown in this preview only. Nothing is uploaded.');
          }}
        />
      </div>
      <form id="organization-profile" className={o.fields} onSubmit={save} noValidate>
        <Field
          label="Organization name"
          value={values.name}
          error={problem.name}
          onChange={(event) => change('name')(event.target.value)}
        />
        <Select label="Type" value={values.type} options={types} onChange={change('type')} />
        <Field
          label="Website"
          type="url"
          value={values.website}
          error={problem.website}
          onChange={(event) => change('website')(event.target.value)}
        />
        <Field
          label="Location"
          value={values.location}
          onChange={(event) => change('location')(event.target.value)}
        />
        <Button type="submit" kind="primary" size="lg" className={cx(o.save, ui.deskOnly)}>
          Save changes
        </Button>
      </form>
      <BottomBar>
        <Button type="submit" form="organization-profile" kind="primary" size="lg">
          Save changes
        </Button>
      </BottomBar>
    </>
  );
}

function MembersTab() {
  const org = organization.use();
  const [leaving, setLeaving] = useState<Member | null>(null);
  return (
    <>
      <table className={o.members} aria-label="Members">
        <thead>
          <tr>
            <th scope="col">Member</th>
            <th scope="col">Role</th>
            <th scope="col">Status</th>
            <th scope="col">Last active</th>
            <th scope="col">
              <span className={o.unseen}>Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {org.members.map((member) => (
            <tr key={member.id}>
              <td>
                <Avatar
                  face={{ initials: initialsFor(member.name), tone: member.tone }}
                  size={32}
                />
                <span>
                  <strong>{member.name}</strong>
                  <span>{member.email}</span>
                </span>
              </td>
              <td>
                {member.role === 'Owner' ? (
                  <span className={o.owner}>Owner</span>
                ) : (
                  <Select<Role>
                    quiet
                    className={o.role}
                    label={`Role of ${member.name}`}
                    value={member.role}
                    options={roles.filter((role) => role !== 'Owner')}
                    onChange={(role) => {
                      setRole(member.id, role);
                      toast(`${member.name} is now ${role} in this preview.`);
                    }}
                  />
                )}
              </td>
              <td>
                <Tag tone={member.status === 'Active' ? 'ok' : 'warn'}>{member.status}</Tag>
              </td>
              <td>
                <span className={ui.deskOnly}>{member.lastActive || 'Not yet'}</span>
                <span className={ui.phoneOnly}>
                  {member.lastActive ? `Last active ${member.lastActive}` : 'Not active yet'}
                </span>
              </td>
              <td>
                {member.role !== 'Owner' && (
                  <Button
                    kind="link"
                    className={o.remove}
                    aria-label={`Remove ${member.name}`}
                    onClick={() => setLeaving(member)}
                  >
                    Remove
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={`Remove ${leaving?.name ?? 'member'}?`}
        footer={
          <>
            <Button size="md" onClick={() => setLeaving(null)}>
              Cancel
            </Button>
            <Button
              size="md"
              kind="danger"
              onClick={() => {
                if (leaving) removeMember(leaving.id);
                setLeaving(null);
                toast('Removed in this preview.');
              }}
            >
              Remove
            </Button>
          </>
        }
      >
        <p>They lose access to {org.name}.</p>
      </Dialog>
    </>
  );
}

function RolesTab() {
  return (
    <>
      <table className={o.permissions} aria-label="What each role can do">
        <thead>
          <tr>
            <th scope="col">Permission</th>
            {roles.map((role) => (
              <th key={role} scope="col">
                {role}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {permissions.map((permission) => (
            <tr key={permission.name}>
              <th scope="row">{permission.name}</th>
              {roles.map((role) => {
                const allowed = permission.roles.includes(role);
                return (
                  <td key={role} data-allowed={allowed || undefined}>
                    {allowed ? <Icon name="check" size={16} /> : <span aria-hidden="true">—</span>}
                    <span className={o.unseen}>{allowed ? 'Allowed' : 'Not allowed'}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className={o.note}>
        <Icon name="shield" size={16} />
        Roles are checked on the server for every action in the planned product. This table is
        read-only here.
      </p>
    </>
  );
}

function InvitationsTab() {
  const org = organization.use();
  const [revoking, setRevoking] = useState<Member | null>(null);
  const invited = org.members.filter((member) => member.status === 'Invited');
  return (
    <>
      {invited.length ? (
        <ul className={o.invitations} aria-label="Invitations">
          {invited.map((member) => (
            <li key={member.id}>
              <Avatar face={{ initials: initialsFor(member.name), tone: member.tone }} size={32} />
              <div>
                <strong>{member.name}</strong>
                <span>
                  {member.email}, {member.role}
                </span>
              </div>
              <div className={o.invitationActions}>
                <Button
                  className={o.resend}
                  aria-label={`Resend the invitation to ${member.name}`}
                  onClick={() => toast('Invitation prepared again. Nothing was sent.')}
                >
                  Resend
                </Button>
                <Button
                  kind="danger"
                  className={o.revoke}
                  aria-label={`Revoke the invitation to ${member.name}`}
                  onClick={() => setRevoking(member)}
                >
                  Revoke
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={o.empty}>No invitations are waiting.</p>
      )}
      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title="Revoke invitation?"
        footer={
          <>
            <Button size="md" onClick={() => setRevoking(null)}>
              Cancel
            </Button>
            <Button
              size="md"
              kind="danger"
              onClick={() => {
                if (revoking) removeMember(revoking.id);
                setRevoking(null);
                toast('Invitation revoked in this preview.');
              }}
            >
              Revoke
            </Button>
          </>
        }
      >
        <p>
          {revoking?.name} will not be able to join {org.name} with it.
        </p>
      </Dialog>
    </>
  );
}

function OrganizationSettings({ tab }: { tab: Tab }) {
  const org = organization.use();
  const [inviting, setInviting] = useState(false);
  const invited = org.members.filter((member) => member.status === 'Invited').length;
  const tabs: { id: Tab; label: ReactNode }[] = [
    { id: 'profile', label: 'Profile' },
    {
      id: 'members',
      label: (
        <>
          Members <Count>{org.members.length}</Count>
        </>
      ),
    },
    { id: 'roles', label: 'Roles' },
    {
      id: 'invitations',
      label: (
        <>
          Invitations <Count>{invited}</Count>
        </>
      ),
    },
  ];
  return (
    <AppShell
      active="jobs"
      bare
      phoneBar={
        <>
          <BackLink href={settings('overview')} />
          <div className={o.barTitle}>
            <h1>Organization settings</h1>
            <p>{org.name}</p>
          </div>
          <button
            type="button"
            className={o.barAction}
            aria-label="Invite member"
            onClick={() => setInviting(true)}
          >
            <Icon name="personAdd" />
          </button>
        </>
      }
    >
      <div className={cx(o.page, o.settings)}>
        <Crumbs
          className={o.crumbs}
          items={[
            { label: org.name, href: settings('overview') },
            { label: 'Organization settings' },
          ]}
        />
        <header className={cx(o.head, o.plain, ui.deskOnly)}>
          <div>
            <h1>Organization settings</h1>
            <p>Profile, people and what each role can do.</p>
          </div>
          <Button size="lg" kind="primary" icon="personAdd" onClick={() => setInviting(true)}>
            Invite member
          </Button>
        </header>
        <Tabs
          className={o.tabs}
          label="Organization settings"
          panelId="organization-panel"
          tabs={tabs}
          value={tab}
          onChange={(next) => {
            window.location.hash = `office/${next}`;
          }}
        />
        <div id="organization-panel" role="tabpanel" aria-label={tab} className={o.tabPanel}>
          {tab === 'profile' ? (
            <ProfileTab />
          ) : tab === 'members' ? (
            <MembersTab />
          ) : tab === 'roles' ? (
            <RolesTab />
          ) : (
            <InvitationsTab />
          )}
        </div>
      </div>
      <InviteDialog open={inviting} onClose={() => setInviting(false)} />
    </AppShell>
  );
}

/* ---- 12.7 Create organization ---- */

const steps = ['Organization', 'Details', 'Invite'];

function Create() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [type, setType] = useState('Company');
  const [website, setWebsite] = useState('');
  const [location, setLocation] = useState('');
  const [emails, setEmails] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const ready = name.trim().length >= 2;

  function add() {
    const next = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(next)) return setProblem('Enter a valid email address.');
    setEmails((list) => (list.includes(next) ? list : [...list, next]));
    setEmail('');
    setProblem(null);
  }
  function next(event: FormEvent) {
    event.preventDefault();
    if (step === 0 && !ready) return;
    if (step === 1 && website.trim() && !/^https?:\/\/\S+\.\S+/.test(website.trim()))
      return setProblem('Start the address with https://');
    setProblem(null);
    if (step < 2) return setStep(step + 1);
    createOrganization(name.trim());
    toast(
      emails.length
        ? `${name.trim()} is created in this preview. No invitation was sent.`
        : `${name.trim()} is created in this preview.`,
    );
    window.location.hash = 'office/workspaces';
  }

  const forward = step === 2 ? 'Create organization' : 'Continue';
  return (
    <AppShell title="Create an organization" back={settings('workspaces')} bare>
      <div className={o.page}>
        <Crumbs
          className={o.crumbs}
          items={[
            { label: 'Workspaces', href: settings('workspaces') },
            { label: 'Create organization' },
          ]}
        />
        <Head
          title="Create an organization"
          text="An organization is a workspace you and your colleagues share. You keep your own account."
        />
        <div className={o.create}>
          <form id="create-organization" className={o.wizard} onSubmit={next} noValidate>
            <ol className={o.steps} aria-label="Steps">
              {steps.map((label, index) => (
                <li key={label} aria-current={index === step ? 'step' : undefined}>
                  <span>{index + 1}</span>
                  {label}
                </li>
              ))}
            </ol>
            {step === 0 ? (
              <>
                <Field
                  label="Organization name"
                  placeholder="e.g. Kestrel Studio"
                  hint="Shown on jobs and your public page"
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
                <Select label="Type" value={type} options={types} onChange={setType} />
              </>
            ) : step === 1 ? (
              <>
                <Field
                  label="Website"
                  type="url"
                  placeholder="https://"
                  hint="Optional"
                  error={problem}
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                />
                <Field
                  label="Location"
                  hint="Optional"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                />
              </>
            ) : (
              <>
                <div className={o.inviteRow}>
                  <Field
                    label="Colleague’s email"
                    type="email"
                    hint="Optional. You can invite people later."
                    error={problem}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                  <Button size="lg" onClick={add}>
                    Add
                  </Button>
                </div>
                {emails.length > 0 && (
                  <ul className={o.added} aria-label="People to invite">
                    {emails.map((item) => (
                      <li key={item}>
                        {item}
                        <Button
                          kind="link"
                          aria-label={`Remove ${item}`}
                          onClick={() => setEmails((list) => list.filter((x) => x !== item))}
                        >
                          Remove
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <div className={cx(o.wizardActions, ui.deskOnly)}>
              {step > 0 && (
                <Button size="lg" onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
              <Button type="submit" kind="primary" size="lg" disabled={step === 0 && !ready}>
                {forward}
              </Button>
            </div>
          </form>
          <aside className={o.get}>
            <h2>What you get</h2>
            <ul>
              {[
                'Members with roles',
                'Jobs posted by the organization',
                'A shared recruiting workspace',
              ].map((item) => (
                <li key={item}>
                  <Icon name="check" size={16} />
                  {item}
                </li>
              ))}
            </ul>
          </aside>
        </div>
      </div>
      <BottomBar>
        {step > 0 && (
          <Button size="lg" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        )}
        <Button
          type="submit"
          form="create-organization"
          kind="primary"
          size="lg"
          disabled={step === 0 && !ready}
        >
          {forward}
        </Button>
      </BottomBar>
    </AppShell>
  );
}

export function SampleOffice({ id }: { id: string }) {
  if (id === 'overview') return <Overview />;
  if (id === 'profile' || id === 'members' || id === 'roles' || id === 'invitations')
    return <OrganizationSettings tab={id} />;
  if (id === 'create') return <Create />;
  return <Workspaces />;
}
