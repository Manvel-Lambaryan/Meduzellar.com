'use client';

import Link from 'next/link';
import { useState } from 'react';
import { phoneQuery } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import { saveFile } from '../../../components/shell/save-file';
import { toast } from '../../../components/shell/toast';
import {
  Avatar,
  BottomBar,
  Button,
  Count,
  Crumbs,
  Dialog,
  Empty,
  IconButton,
  LinkButton,
  cx,
  ui,
} from '../../../components/shell/ui';
import { mustPerson } from '../../../demo/network';
import { detailsOf } from '../../../demo/profiles';
import {
  moveTo,
  recruiting,
  stages,
  toggleCompare,
  toggleStar,
  type Candidate,
} from '../../../demo/recruiting';
import { JobsFrame } from './frame';
import styles from './jobs.module.css';

export const roleLine = (id: string) => {
  const person = mustPerson(id);
  return `${person.headline.split(' · ')[0]}, ${person.place}`;
};
const scheduleOf = ({ role, person }: Candidate) =>
  `/jobs/recruiting/schedule?role=${role}&candidate=${person}`;

export function ApplicantsPage({ roleId }: { roleId: string }) {
  const { roles, candidates } = recruiting.use();
  const own = candidates.filter((item) => item.role === roleId);
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [cv, setCv] = useState(false);
  const title = roles.find((role) => role.id === roleId)?.title ?? 'Product Designer';
  // The board opens on the person who is furthest along.
  const shown =
    own.find((item) => item.person === open) ??
    [...own].sort((a, b) => stages.indexOf(b.stage) - stages.indexOf(a.stage))[0];
  const compared = own.filter((item) => item.compared);

  const exportList = () => {
    saveFile(
      `applicants-${roleId}.csv`,
      'text/csv',
      [
        'Name,Headline,Stage,Starred',
        ...own.map(
          (item) =>
            `"${mustPerson(item.person).name}","${roleLine(item.person)}",${item.stage},${item.starred ? 'yes' : 'no'}`,
        ),
      ].join('\n'),
    );
    toast('The sample list was saved as a CSV file.');
  };

  const compare = (
    <Button
      size="lg"
      icon="people"
      disabled={compared.length < 2}
      onClick={() => setComparing(true)}
    >
      Compare {compared.length} candidates
    </Button>
  );

  const panel = shown ? (
    <Panel key={shown.person} candidate={shown} onCv={() => setCv(true)} />
  ) : null;

  return (
    <JobsFrame
      title="Applicants"
      ownHeading
      back="/jobs/recruiting"
      bare
      phoneBar={
        <>
          <Link href="/jobs/recruiting" className={styles.back} aria-label="Back">
            <Icon name="back" size={20} />
          </Link>
          <p className={styles.twoLines}>
            Applicants <small>{title}</small>
          </p>
          <IconButton icon="download" label="Export list" onClick={exportList} />
        </>
      }
    >
      <div className={cx(styles.page, styles.applicants)}>
        <Crumbs
          items={[
            { label: 'Jobs', href: '/jobs' },
            { label: 'Recruiting', href: '/jobs/recruiting' },
            { label: `${title} applicants` },
          ]}
        />
        <header>
          <div>
            <h1>Applicants, {title}</h1>
            <p>
              Review applications and move people through your own stages. Meduzellar does not rank
              or filter candidates automatically.
            </p>
          </div>
          <div className={ui.deskOnly}>
            {compare}
            <Button kind="link" size="lg" icon="download" onClick={exportList}>
              Export list
            </Button>
          </div>
        </header>
        <div className={styles.board}>
          {stages.map((stage) => {
            const here = own.filter((item) => item.stage === stage);
            return (
              <section key={stage} aria-label={stage} data-empty={!here.length || undefined}>
                <h2>
                  {stage} <Count>{here.length}</Count>
                </h2>
                {here.length ? (
                  <ul>
                    {here.map((item) => {
                      const person = mustPerson(item.person);
                      return (
                        <li key={item.person} data-open={item === shown || undefined}>
                          <Avatar face={person} />
                          <div>
                            <button
                              type="button"
                              aria-label={`Open ${person.name}`}
                              onClick={() => {
                                setOpen(item.person);
                                setSheet(window.matchMedia(phoneQuery).matches);
                              }}
                            >
                              {person.name}
                            </button>
                            <p>{roleLine(item.person)}</p>
                          </div>
                          <IconButton
                            icon={item.starred ? 'starFilled' : 'star'}
                            size={14}
                            label={
                              item.starred ? `Remove star: ${person.name}` : `Star ${person.name}`
                            }
                            aria-pressed={item.starred}
                            className={styles.star}
                            onClick={() => toggleStar(roleId, item.person)}
                          />
                          <label className={styles.check}>
                            <input
                              type="checkbox"
                              checked={item.compared}
                              onChange={() => toggleCompare(roleId, item.person)}
                            />
                            Compare<span className={styles.unseen}> {person.name}</span>
                          </label>
                          <LinkButton kind="link" href={scheduleOf(item)} className={ui.phoneOnly}>
                            Schedule interview
                          </LinkButton>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p>No candidates in this stage.</p>
                )}
              </section>
            );
          })}
          <aside className={ui.deskOnly} aria-label="Candidate">
            {panel ?? <Empty title="No applicants yet" />}
          </aside>
        </div>
        <BottomBar>{compare}</BottomBar>
        <Dialog open={sheet && Boolean(shown)} onClose={() => setSheet(false)} title="Candidate">
          <div className={styles.sheetPanel}>{panel}</div>
        </Dialog>
        <Dialog
          open={comparing}
          onClose={() => setComparing(false)}
          title={`Compare ${compared.length} candidates`}
          wide
        >
          <ul className={styles.compare}>
            {compared.map((item) => {
              const person = mustPerson(item.person);
              const { about } = detailsOf(item.person);
              return (
                <li key={item.person}>
                  <Avatar face={person} size={48} />
                  <h3>{person.name}</h3>
                  <p>{roleLine(item.person)}</p>
                  <dl>
                    <dt>Stage</dt>
                    <dd>{item.stage}</dd>
                    <dt>Skills</dt>
                    <dd>{person.tags.join(', ')}</dd>
                    <dt>Mutual connections</dt>
                    <dd>{person.mutual}</dd>
                    {about ? (
                      <>
                        <dt>About</dt>
                        <dd>{about}</dd>
                      </>
                    ) : null}
                  </dl>
                </li>
              );
            })}
          </ul>
        </Dialog>
        <Dialog
          open={cv && Boolean(shown)}
          onClose={() => setCv(false)}
          title="CV sent with the application"
          footer={<Button onClick={() => setCv(false)}>Close</Button>}
        >
          {shown ? <CvSample person={shown.person} /> : null}
        </Dialog>
      </div>
    </JobsFrame>
  );
}

function CvSample({ person: id }: { person: string }) {
  const person = mustPerson(id);
  const { about, experience } = detailsOf(id);
  return (
    <div className={styles.cv}>
      <h3>{person.name}</h3>
      <p>{roleLine(id)}</p>
      {about ? <p>{about}</p> : null}
      {experience.map((item) => (
        <p key={item.id}>
          <strong>{item.title}</strong>, {item.company}, {item.years}
        </p>
      ))}
      <p>{person.tags.join(', ')}</p>
      <small>Sample CV. No file is stored or opened in this preview.</small>
    </div>
  );
}

function Panel({ candidate, onCv }: { candidate: Candidate; onCv: () => void }) {
  const person = mustPerson(candidate.person);
  const { about } = detailsOf(candidate.person);
  const next = stages[stages.indexOf(candidate.stage) + 1];
  return (
    <div className={styles.panel}>
      <header>
        <Avatar face={person} />
        <div>
          <h2>{person.name}</h2>
          <p>{roleLine(candidate.person)}</p>
        </div>
      </header>
      {about ? <p>{about}</p> : null}
      <small>
        {candidate.invited
          ? `Interview ${candidate.invited}`
          : `${person.mutual} mutual connections`}
      </small>
      <div className={styles.cvRow}>
        <Icon name="file" size={18} />
        <span>CV sent with the application</span>
        <button type="button" onClick={onCv}>
          Open
        </button>
      </div>
      <LinkButton size="lg" icon="person" href={`/network/profiles/${person.id}`}>
        View professional profile
      </LinkButton>
      <LinkButton kind="primary" size="lg" icon="calendar" href={scheduleOf(candidate)}>
        Schedule interview
      </LinkButton>
      <div>
        {next ? (
          <Button
            onClick={() => {
              moveTo(candidate.role, person.id, next);
              toast(`${person.name} moved to ${next}.`);
            }}
          >
            Move to {next}
          </Button>
        ) : null}
        <LinkButton kind="link" icon="chats" href={`/chat/${person.id}`}>
          Message
        </LinkButton>
      </div>
    </div>
  );
}
