'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { Stages } from '../../../components/shell/stages';
import { toast } from '../../../components/shell/toast';
import {
  Button,
  Dialog,
  LinkButton,
  PageHead,
  Select,
  Tag,
  cx,
  ui,
  type Tone,
} from '../../../components/shell/ui';
import {
  activity,
  closeRole,
  employers,
  recruiting,
  stages,
  type Role,
  type RoleStatus,
} from '../../../demo/recruiting';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

const tones: Record<RoleStatus, Tone> = { Published: 'ok', Draft: 'warn', Closed: 'plain' };
const applicantsOf = (role: string) => `/jobs/recruiting/applicants?role=${role}`;
const editOf = (role: string) => `/jobs/recruiting/new?role=${role}`;
const joined = (names: string[]) =>
  names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export function RecruitingPage() {
  const { company, roles, candidates } = recruiting.use();
  const [closing, setClosing] = useState<Role | null>(null);
  const own = roles.filter((role) => role.company === company);
  const titles = (status: RoleStatus) =>
    own.filter((role) => role.status === status).map((role) => role.title);
  const open = titles('Published');
  const drafts = titles('Draft');
  const { fresh, interviews, attention } = activity[company];
  const waiting = attention.filter(({ role }) =>
    own.some((item) => item.id === role && item.status === 'Published'),
  );
  const lead = own.find((role) => role.status === 'Published');
  const stats = [
    ['Open roles', 'Open roles', open.length, joined(open) || 'none right now'],
    ['New applicants', 'New applicants, 7 days', fresh, 'in the last 7 days'],
    [
      'In interview',
      'In interview',
      interviews,
      interviews ? (open.length === 2 ? 'across both roles' : 'across all roles') : 'nobody yet',
    ],
    ['Drafts', 'Drafts', drafts.length, joined(drafts) || 'no drafts'],
  ] as const;

  return (
    <JobsFrame
      tab="recruiting"
      title="Recruiting"
      back="/jobs/applications"
      bare
      mascot
      phoneEnd={
        <LinkButton
          kind="text"
          href="/jobs/recruiting/new"
          aria-label="Create job"
          className={styles.plus}
        >
          <Icon name="plus" size={20} />
        </LinkButton>
      }
    >
      <div className={cx(styles.page, styles.recruiting)}>
        <PageHead
          title={<span className={ui.deskOnly}>Recruiting</span>}
          text={<span className={ui.deskOnly}>Open roles and incoming applications.</span>}
        >
          <div className={styles.employer}>
            <Icon name="building" size={18} className={ui.deskOnly} />
            <Select
              label="Recruiting for"
              value={company}
              options={employers}
              onChange={(next) => recruiting.set({ company: next })}
            />
          </div>
          <LinkButton
            kind="primary"
            size="lg"
            icon="plus"
            href="/jobs/recruiting/new"
            className={ui.deskOnly}
          >
            Create job
          </LinkButton>
        </PageHead>
        <dl className={styles.stats}>
          {stats.map(([label, short, value, detail]) => (
            <div key={label}>
              <dt>
                <span className={ui.deskOnly}>{label}</span>
                <span className={ui.phoneOnly}>{short}</span>
              </dt>
              <dd>
                <strong>{value}</strong>
                <small className={ui.deskOnly}>{detail}</small>
              </dd>
            </div>
          ))}
        </dl>
        <div className={styles.desk}>
          <section>
            <h2>Roles</h2>
            <p className={cx(styles.rolesHead, ui.deskOnly)} aria-hidden="true">
              <span>Role</span>
              <span>Status</span>
              <span>Applicants</span>
              <span>Posted</span>
            </p>
            <ul className={styles.roles}>
              {own.map((role) => (
                <li key={role.id}>
                  <h3>{role.title}</h3>
                  <span>
                    <Tag tone={tones[role.status]}>{role.status}</Tag>
                  </span>
                  <p className={ui.deskOnly}>
                    {role.applicants}
                    <span className={styles.unseen}> applicants</span>
                  </p>
                  <p className={ui.deskOnly}>{role.posted}</p>
                  <p className={ui.phoneOnly}>
                    {role.applicants} applicants, {role.postedLong}
                  </p>
                  <div>
                    <LinkButton kind="link" href={editOf(role.id)}>
                      Edit<span className={styles.unseen}> {role.title}</span>
                    </LinkButton>
                    {role.status === 'Draft' ? null : (
                      <LinkButton href={applicantsOf(role.id)} data-first="">
                        Applicants<span className={styles.unseen}> for {role.title}</span>
                      </LinkButton>
                    )}
                    {role.status === 'Published' ? (
                      <Button kind="link" onClick={() => setClosing(role)}>
                        Close job
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {waiting.length ? (
            <section>
              <h2>Needs your attention</h2>
              <ul className={styles.attention}>
                {waiting.map((item) => (
                  <li key={item.title}>
                    <Link href={applicantsOf(item.role)}>
                      <span aria-hidden="true">
                        <Icon name="people" size={16} />
                      </span>
                      <span>
                        <strong>{item.title}</strong>
                        {own.find((role) => role.id === item.role)?.title}
                      </span>
                      <Icon name="chevronRight" size={16} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        {lead ? (
          <section className={cx(styles.pipeline, ui.deskOnly)}>
            <header>
              <h2>Pipeline: {lead.title}</h2>
              <p>
                You move people through your own stages. Meduzellar does not rank or filter
                candidates automatically.
              </p>
              <LinkButton href={applicantsOf(lead.id)}>Open board</LinkButton>
            </header>
            <Stages
              kind="counts"
              label={`Candidates for ${lead.title}`}
              items={stages.map((stage) => {
                const count = candidates.filter(
                  (item) => item.role === lead.id && item.stage === stage,
                ).length;
                return { label: stage, count, state: count ? 'done' : 'next' };
              })}
            />
          </section>
        ) : null}
        <Dialog
          open={closing !== null}
          onClose={() => setClosing(null)}
          title={`Close ${closing?.title ?? 'this job'}?`}
          footer={
            <>
              <Button onClick={() => setClosing(null)}>Keep it open</Button>
              <Button
                kind="danger"
                onClick={() => {
                  if (closing) closeRole(closing.id);
                  toast(`${closing?.title} is closed in this preview.`);
                  setClosing(null);
                }}
              >
                Close job
              </Button>
            </>
          }
        >
          <p>
            The job leaves the public list and stops accepting applications. The people who already
            applied stay on the board.
          </p>
        </Dialog>
      </div>
    </JobsFrame>
  );
}
