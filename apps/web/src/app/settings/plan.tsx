'use client';

/** Plan & usage: what the account includes. Paid plans are not priced, and nothing is billed. */
import Link from 'next/link';
import { useState } from 'react';
import { useMe } from '../../components/shell/account';
import { Icon } from '../../components/shell/icons';
import { Avatar, Button, LinkButton, Tag } from '../../components/shell/ui';
import { toast } from '../../components/shell/toast';
import { NewCase } from '../../components/support/dialogs';
import { useCases } from '../../components/support/use-cases';
import { useAllowance } from '../(app)/ai/conversations';
import { memberships, organization } from '../../demo/organization';
import { settingsStore } from '../../demo/settings';
import type { Workspace } from './office-live';
import { PanelHead } from './panel';
import { useSource, type Account } from './source';
import s from './settings.module.css';

type Row = {
  id: string;
  name: string;
  initials: string;
  tone: string;
  line: string;
  action?: { label: string; href: string } | undefined;
};

const roleWords = { Owner: 'owner', Admin: 'admin', Recruiter: 'recruiter', Member: 'member' };

function useSampleRows(name: string, initials: string): Row[] {
  const org = organization.use();
  return [
    { id: 'personal', name, initials, tone: 'blue', line: 'Personal, Free plan' },
    ...[...memberships, ...org.created].map((item) => ({
      id: item.id,
      name: item.id === 'kestrel' ? org.name : item.name,
      initials: item.initials,
      tone: item.tone,
      line: `Organization, ${roleWords[item.role]}`,
      action:
        item.role === 'Recruiter'
          ? { label: 'Recruiting', href: '/jobs/recruiting' }
          : item.role === 'Member'
            ? undefined
            : { label: 'Manage members', href: '/settings#office/members' },
    })),
  ];
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className={s.planWorkspaces}>
      {rows.map((row) => (
        <li key={row.id}>
          <Avatar
            face={{ initials: row.initials, tone: row.tone }}
            size={32}
            square={row.id !== 'personal'}
          />
          <strong>{row.name}</strong>
          <span>{row.line}</span>
          {row.action && (
            <LinkButton href={row.action.href} kind="link">
              {row.action.label}
            </LinkButton>
          )}
        </li>
      ))}
    </ul>
  );
}

function SampleRows({ name, initials }: { name: string; initials: string }) {
  return <Rows rows={useSampleRows(name, initials)} />;
}

function LiveRows({ name, initials }: { name: string; initials: string }) {
  const list = useSource<{ items: Workspace[] }>('/api/v1/organizations/workspaces');
  const items = list.state.kind === 'live' ? list.state.data.items : [];
  return (
    <Rows
      rows={[
        { id: 'personal', name, initials, tone: 'blue', line: 'Personal, Free plan' },
        ...items.map((item) => ({
          id: item.id,
          name: item.name,
          initials: item.name.slice(0, 2).toUpperCase(),
          tone: 'kestrel',
          line: `Organization, ${item.role === 'OWNER' ? 'owner' : item.role === 'ADMIN' ? 'admin' : 'member'}`,
          action:
            item.role === 'MEMBER'
              ? undefined
              : { label: 'Manage members', href: '/settings#office/members' },
        })),
      ]}
    />
  );
}

const plans = [
  {
    id: 'free',
    name: 'Free',
    price: '$0',
    note: 'For getting started',
    features: ['Private messaging', 'One professional profile'],
  },
  {
    id: 'plus',
    name: 'Plus',
    price: 'Not priced yet',
    note: 'Illustrative; pricing is undecided',
    features: ['Higher AI allowance', 'Larger file uploads', 'Priority support'],
  },
  {
    id: 'organization',
    name: 'Organization',
    price: 'Not priced yet',
    note: 'Illustrative; pricing is undecided',
    features: ['Members and roles', 'Shared recruiting workspace', 'Audit history'],
  },
];

export function Plan({ account }: { account: Account }) {
  const me = useMe();
  const allowance = useAllowance(true);
  const { notifyPriced } = settingsStore.use();
  const cases = useCases();
  const [asking, setAsking] = useState(false);
  const name = me === 'loading' ? '' : (me.name ?? 'Your account');
  const initials = me === 'loading' ? '' : me.initials;

  const actions = {
    free: (
      <Button size="lg" wide disabled>
        Current plan
      </Button>
    ),
    plus: (
      <Button
        size="lg"
        wide
        disabled={notifyPriced}
        onClick={() => {
          settingsStore.set({ notifyPriced: true });
          toast('Noted in this preview. Nothing is sent.');
        }}
      >
        {notifyPriced ? 'We’ll tell you' : 'Tell me when it’s priced'}
      </Button>
    ),
    organization: (
      <Button size="lg" wide onClick={() => setAsking(true)}>
        Ask a question
      </Button>
    ),
  } as Record<string, React.ReactNode>;

  return (
    <>
      <PanelHead
        title="Plan & usage"
        text="What your account includes, and how much you have used."
      />
      <div className={s.usage}>
        <div>
          <span>AI messages this month</span>
          {allowance ? (
            <>
              <strong>
                {allowance.used} of {allowance.limit}
              </strong>
              <span
                className={s.meter}
                role="progressbar"
                aria-label="AI messages used this month"
                aria-valuemin={0}
                aria-valuemax={allowance.limit}
                aria-valuenow={allowance.used}
              >
                <span style={{ inlineSize: `${(allowance.used / allowance.limit) * 100}%` }} />
              </span>
              <small>Renews on the 1st.</small>
            </>
          ) : (
            <strong>{allowance === undefined ? '…' : 'Not available'}</strong>
          )}
        </div>
        <div>
          <span>Professional profiles</span>
          <strong>1 of 1</strong>
          <Link href="/network/me">View profile</Link>
        </div>
        <div>
          <span>Private messaging</span>
          <strong>Included</strong>
          <Link href="/chat">Open messages</Link>
        </div>
      </div>

      {account.kind === 'live' && (
        <p className={s.previewNote}>
          {allowance
            ? 'AI messages are counted; the other figures are illustrative.'
            : 'Usage figures are illustrative; nothing is counted yet.'}
        </p>
      )}

      <section className={s.plansPart} aria-labelledby="plans">
        <h2 id="plans">Plans</h2>
        <p>Paid plans are illustrative. Their pricing is not decided yet.</p>
        <ul className={s.plans}>
          {plans.map((plan) => (
            <li key={plan.id} data-current={plan.id === 'free' || undefined}>
              <h3>
                {plan.name}
                {plan.id === 'free' && (
                  <Tag tone="blue" className={s.yourPlan}>
                    Your plan
                  </Tag>
                )}
              </h3>
              <strong>{plan.price}</strong>
              <p>{plan.note}</p>
              <ul>
                {[
                  ...plan.features,
                  ...(plan.id === 'free' ? [`${allowance?.limit ?? 20} AI messages a month`] : []),
                ].map((feature) => (
                  <li key={feature}>
                    <Icon name="check" size={14} />
                    {feature}
                  </li>
                ))}
              </ul>
              {actions[plan.id]}
            </li>
          ))}
        </ul>
      </section>

      <section className={s.workspacesPart} aria-labelledby="plan-workspaces">
        <h2 id="plan-workspaces">Workspaces</h2>
        {account.kind === 'live' ? (
          <LiveRows name={name} initials={initials} />
        ) : (
          <SampleRows name={name} initials={initials} />
        )}
        <p>There is nothing to pay on the Free plan.</p>
      </section>
      <NewCase cases={cases} open={asking} onClose={() => setAsking(false)} />
    </>
  );
}
