'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import {
  Area,
  Avatar,
  Button,
  Field,
  LinkButton,
  Switch,
  Tag,
  cx,
  ui,
} from '../../../components/shell/ui';
import {
  myInsights,
  myProfile,
  myRepositories,
  type Experience,
  type MyProfile,
} from '../../../demo/profiles';
import { toggled } from '../../../demo/store';
import { NetworkFrame } from './frame';
import styles from './profile.module.css';

const sections = [
  { id: 'basic', label: 'Basic information' },
  { id: 'career', label: 'Career history' },
  { id: 'skills', label: 'Skills and services' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'cv', label: 'Career preferences and CV' },
  { id: 'accounts', label: 'Connected accounts' },
  { id: 'privacy', label: 'Privacy and visibility' },
  { id: 'insights', label: 'Profile insights' },
] as const;
type EditSection = (typeof sections)[number]['id'];

type Change = (change: Partial<MyProfile>) => void;

function Basic({ draft, change }: { draft: MyProfile; change: Change }) {
  const field = (key: 'name' | 'location' | 'headline' | 'industry' | 'role' | 'company') => ({
    value: draft[key],
    maxLength: 120,
    onChange: (event: { target: { value: string } }) => change({ [key]: event.target.value }),
  });
  return (
    <>
      <Field
        label="Display name"
        autoComplete="off"
        required
        error={draft.name.trim() ? null : 'Enter the name visitors see.'}
        {...field('name')}
      />
      <Field label="Location" autoComplete="off" {...field('location')} />
      <Field
        label="Headline"
        hint="Shown under your name everywhere."
        className={styles.full}
        {...field('headline')}
      />
      <Field label="Industry" {...field('industry')} />
      <Field label="Current role" {...field('role')} />
      <Field label="Company" className={styles.full} {...field('company')} />
      <Area
        label="Professional introduction"
        className={styles.full}
        rows={2}
        maxLength={600}
        value={draft.about}
        onChange={(event) => change({ about: event.target.value })}
      />
      <Field
        label="Portfolio website"
        type="url"
        inputMode="url"
        className={styles.full}
        maxLength={200}
        value={draft.website}
        onChange={(event) => change({ website: event.target.value })}
      />
    </>
  );
}

function Career({ draft, change }: { draft: MyProfile; change: Change }) {
  const update = (id: string, next: Partial<Experience>) =>
    change({
      experience: draft.experience.map((item) => (item.id === id ? { ...item, ...next } : item)),
    });
  return (
    <div className={styles.full}>
      <ul className={styles.editRows}>
        {draft.experience.map((item) => (
          <li key={item.id}>
            <Field
              label="Role"
              value={item.title}
              maxLength={120}
              onChange={(event) => update(item.id, { title: event.target.value })}
            />
            <Field
              label="Company"
              value={item.company}
              maxLength={120}
              onChange={(event) => update(item.id, { company: event.target.value })}
            />
            <Field
              label="Years"
              value={item.years}
              maxLength={40}
              onChange={(event) => update(item.id, { years: event.target.value })}
            />
            <Button
              kind="text"
              icon="trash"
              aria-label={`Remove ${item.title || 'this role'}`}
              onClick={() =>
                change({ experience: draft.experience.filter((other) => other.id !== item.id) })
              }
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <Button
        icon="plus"
        onClick={() =>
          change({
            experience: [
              ...draft.experience,
              { id: `role-${Date.now()}`, title: '', company: '', years: '' },
            ],
          })
        }
      >
        Add a role
      </Button>
    </div>
  );
}

function SkillList({ draft, change }: { draft: MyProfile; change: Change }) {
  const [value, setValue] = useState('');
  const add = () => {
    const skill = value.trim();
    if (skill && !draft.skills.includes(skill)) change({ skills: [...draft.skills, skill] });
    setValue('');
  };
  return (
    <div className={styles.full}>
      <div className={styles.addRow}>
        <Field
          label="Add a skill or service"
          value={value}
          maxLength={40}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            add();
          }}
        />
        <Button size="lg" onClick={add} disabled={!value.trim()}>
          Add
        </Button>
      </div>
      <p className={styles.topics}>
        {draft.skills.map((skill) => (
          <button
            key={skill}
            type="button"
            className={ui.chip}
            aria-label={`Remove ${skill}`}
            onClick={() => change({ skills: draft.skills.filter((item) => item !== skill) })}
          >
            {skill}
            <Icon name="close" size={12} />
          </button>
        ))}
      </p>
    </div>
  );
}

const Row = ({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) => (
  <div className={styles.settingRow}>
    <div>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
    {children}
  </div>
);

function Portfolio({ draft, change }: { draft: MyProfile; change: Change }) {
  if (!draft.repositories)
    return (
      <div className={cx(styles.noProjects, styles.full)}>
        <h3>No projects shown</h3>
        <p>Projects will appear here when published.</p>
        <LinkButton href="/network/me/github" icon="branch">
          Connect GitHub
        </LinkButton>
      </div>
    );
  return (
    <div className={styles.full}>
      {myRepositories.map((item) => (
        <Row key={item.name} title={item.name} text={item.text}>
          <Switch
            label={`Show ${item.name}`}
            checked={draft.repositories!.includes(item.name)}
            onChange={() => change({ repositories: toggled(draft.repositories!, item.name) })}
          />
        </Row>
      ))}
    </div>
  );
}

function Preferences({ draft, change }: { draft: MyProfile; change: Change }) {
  return (
    <div className={styles.full}>
      <Row title="Open to opportunities" text="Visitors see it next to your name.">
        <Switch
          label="Open to opportunities"
          checked={draft.open}
          onChange={(open) => change({ open })}
        />
      </Row>
      {['Remote', 'Hybrid', 'On-site'].map((mode) => (
        <Row key={mode} title={mode} text="Work arrangement you would consider.">
          <Switch
            label={mode}
            checked={draft.arrangements.includes(mode)}
            onChange={() => change({ arrangements: toggled(draft.arrangements, mode) })}
          />
        </Row>
      ))}
      <Row title={draft.cv} text="Private CV, never public">
        <Button
          onClick={() => toast('Uploads are simulated in this concept. No file is read or sent.')}
        >
          Replace
        </Button>
      </Row>
    </div>
  );
}

function Accounts({ draft, change }: { draft: MyProfile; change: Change }) {
  return (
    <div className={styles.full}>
      <Row title="GitHub" text={draft.repositories ? 'Sample account connected.' : 'Not connected'}>
        {draft.repositories ? (
          <Button onClick={() => change({ repositories: null })}>Disconnect</Button>
        ) : (
          <LinkButton href="/network/me/github">Connect</LinkButton>
        )}
      </Row>
      <Row title="LinkedIn" text={draft.linkedin ? 'Sample profile imported.' : 'Not connected'}>
        <LinkButton href="/network/me/linkedin">Import profile</LinkButton>
      </Row>
    </div>
  );
}

function Privacy({ draft, change }: { draft: MyProfile; change: Change }) {
  return (
    <div className={styles.full}>
      <Row title="Public professional profile" text="People on Meduzellar can open your profile.">
        <Switch
          label="Public professional profile"
          checked={draft.publicProfile}
          onChange={(publicProfile) => change({ publicProfile })}
        />
      </Row>
      <Row title="Appear in search" text="Your name and headline can be found.">
        <Switch
          label="Appear in search"
          checked={draft.searchable}
          onChange={(searchable) => change({ searchable })}
        />
      </Row>
      <p className={styles.fine}>
        Your CV and insights are never public.{' '}
        <Link href="/settings#personal/privacy">Privacy settings</Link>
      </p>
    </div>
  );
}

const Insights = () => (
  <div className={cx(styles.full, styles.insights)}>
    <dl>
      <div>
        <dd>{myInsights.views}</dd>
        <dt>Profile views</dt>
      </div>
      <div>
        <dd>{myInsights.appearances}</dd>
        <dt>Search appearances</dt>
      </div>
    </dl>
    <p className={styles.fine}>Illustrative sample, last 30 days.</p>
  </div>
);

/** The card visitors would see, following the draft as it is typed. */
const Preview = ({ draft }: { draft: MyProfile }) => (
  <div className={styles.previewCard}>
    <div className={ui.cover} aria-hidden="true" />
    <Avatar face={{ initials: 'MT', tone: 'blue' }} size={50} className={styles.ring} />
    <strong>{draft.name}</strong>
    <p>{draft.headline}</p>
    <p>{[draft.company, draft.location].filter(Boolean).join(', ')}</p>
    <p>{draft.about}</p>
    <span className={styles.topics}>
      {draft.skills.map((skill) => (
        <Tag key={skill}>{skill}</Tag>
      ))}
    </span>
  </div>
);

export function EditProfile({ open }: { open: string | undefined }) {
  const router = useRouter();
  const saved = myProfile.use();
  const [draft, setDraft] = useState<MyProfile | null>(null);
  const chips = useRef<HTMLElement>(null);
  const value = draft ?? saved;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const change: Change = (next) => setDraft({ ...value, ...next });
  const { id: section, label: title } = sections.find((item) => item.id === open) ?? sections[0];

  useEffect(() => {
    const row = chips.current;
    const active = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && active) row.scrollLeft = Math.max(0, active.offsetLeft - 16);
  }, [section]);

  // Leaving the page with typed changes asks first, as the browser does everywhere else.
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  function save(event: FormEvent) {
    event.preventDefault();
    if (!dirty || !value.name.trim()) return;
    myProfile.set(value);
    setDraft(null);
    toast('Profile saved.');
  }

  const parts: Record<EditSection, React.ReactNode> = {
    basic: <Basic draft={value} change={change} />,
    career: <Career draft={value} change={change} />,
    skills: <SkillList draft={value} change={change} />,
    portfolio: <Portfolio draft={value} change={change} />,
    cv: <Preferences draft={value} change={change} />,
    accounts: <Accounts draft={value} change={change} />,
    privacy: <Privacy draft={value} change={change} />,
    insights: <Insights />,
  };
  const status = dirty ? 'Unsaved changes' : 'No changes';
  return (
    <NetworkFrame
      tab="me"
      title="Edit profile"
      ownHeading
      back="/network/me"
      bare
      phoneEnd={
        <button
          type="button"
          className={styles.previewLink}
          onClick={() => router.push('/network/me?view=visitor')}
        >
          Preview
        </button>
      }
    >
      <form className={styles.edit} onSubmit={save} noValidate>
        <nav ref={chips} aria-label="Profile sections">
          <Link href="/network/me" className={ui.deskOnly}>
            <Icon name="back" size={14} />
            My profile
          </Link>
          <ul>
            {sections.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/network/me/edit?section=${item.id}`}
                  scroll={false}
                  aria-current={item.id === section ? 'page' : undefined}
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.editMain}>
          <h1>{title}</h1>
          <div className={styles.fields}>{parts[section]}</div>
          <footer>
            <p aria-live="polite">{status}</p>
            <Button kind="primary" size="lg" type="submit" disabled={!dirty}>
              Save changes
            </Button>
            <Button size="lg" onClick={() => setDraft(null)}>
              Discard
            </Button>
          </footer>
        </div>
        <aside className={ui.deskOnly} aria-label="Preview">
          <p>Preview, as visitors see it</p>
          <Preview draft={value} />
        </aside>
      </form>
    </NetworkFrame>
  );
}
