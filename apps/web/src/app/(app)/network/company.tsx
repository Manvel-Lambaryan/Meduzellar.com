'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Avatar, Button, LinkButton, Tabs, Tag, cx, ui } from '../../../components/shell/ui';
import type { Company } from '../../../demo/companies';
import { jobList } from '../../../demo/jobs';
import { mustPerson, network, toggleFollow } from '../../../demo/network';
import { NetworkFrame } from './frame';
import styles from './profile.module.css';

type Tab = 'about' | 'jobs' | 'people';

export function CompanyPage({ company }: { company: Company }) {
  const { following } = network.use();
  const [tab, setTab] = useState<Tab>('about');
  const jobs = jobList.filter((job) => job.company.id === company.id);
  const followed = following.includes(`company:${company.id}`);
  const contact = company.people[0];
  const website = () =>
    toast(`${company.website} is a sample address, so there is no website to open.`);
  const facts = [
    { icon: 'location', label: 'Location', value: company.location },
    { icon: 'building', label: 'Work style', value: company.workStyle },
    { icon: 'link', label: 'Website', value: company.website },
  ] as const;

  const roles = (
    <ul className={styles.roles}>
      {jobs.map((job) => (
        <li key={job.id}>
          <div>
            <h3>{job.title}</h3>
            <p>
              {job.place}, posted {job.postedLong}
            </p>
            <span>
              <Tag>{job.mode}</Tag>
              <Tag>{job.type}</Tag>
            </span>
          </div>
          <strong>{job.salary}</strong>
          <LinkButton href={`/jobs/${job.id}`} aria-label={`View job: ${job.title}`}>
            View job
          </LinkButton>
        </li>
      ))}
    </ul>
  );
  const count = (value: number) => <span className={styles.count}>{value}</span>;

  return (
    <NetworkFrame tab="discover" plain ownHeading title={company.name} back="/network/discover">
      <div className={cx(ui.cover, styles.companyCover)} aria-hidden="true" />
      <div className={cx(styles.page, styles.company)}>
        <header className={styles.companyHead}>
          <Avatar face={company} square size={96} className={cx(styles.ring, ui.deskOnly)} />
          <Avatar face={company} square size={64} className={cx(styles.ring, ui.phoneOnly)} />
          <div>
            <h1 className={styles.name}>{company.name}</h1>
            <p>{company.tagline}</p>
          </div>
          <div className={styles.companyActions}>
            <Button
              kind={followed ? 'outline' : 'primary'}
              size="lg"
              aria-pressed={followed}
              onClick={() => toggleFollow(`company:${company.id}`)}
            >
              {followed ? 'Following' : 'Follow'}
            </Button>
            <LinkButton href={contact ? `/chat/${contact}` : '/chat'} size="lg" icon="chats">
              Message
            </LinkButton>
            <Button
              size="lg"
              icon="external"
              onClick={website}
              className={styles.iconOnPhone}
              aria-label="Website"
            >
              <span className={ui.deskOnly}>Website</span>
            </Button>
          </div>
        </header>
        <Tabs<Tab>
          label={company.name}
          value={tab}
          onChange={setTab}
          className={styles.tabs}
          tabs={[
            { id: 'about', label: 'About' },
            { id: 'jobs', label: <>Open jobs {count(jobs.length)}</> },
            { id: 'people', label: <>People {count(company.people.length)}</> },
          ]}
        />
        <div className={styles.companyBody}>
          <div>
            {tab === 'about' ? (
              <>
                <p className={styles.about}>{company.about}</p>
                <h2>What they offer</h2>
                <ul className={styles.offers}>
                  {company.offers.map((offer) => (
                    <li key={offer}>
                      <Icon name="check" size={16} />
                      {offer}
                    </li>
                  ))}
                </ul>
                <h2>Open roles</h2>
                {roles}
              </>
            ) : tab === 'jobs' ? (
              roles
            ) : (
              <ul className={styles.peopleRows}>
                {company.people.map(mustPerson).map((person) => (
                  <li key={person.id}>
                    <Avatar face={person} />
                    <div>
                      <Link href={`/network/profiles/${person.id}`}>{person.name}</Link>
                      <p>{person.headline}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <aside aria-label="Company details">
            <dl className={styles.facts}>
              {facts.map((fact) => (
                <div key={fact.label}>
                  <Icon name={fact.icon} size={16} />
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
            <div className={styles.note}>
              <p>Applications you send here share only the CV and answers you choose.</p>
              <LinkButton href="/jobs/applications" kind="link">
                My applications
              </LinkButton>
            </div>
          </aside>
        </div>
      </div>
    </NetworkFrame>
  );
}
