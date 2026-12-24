import { type CSSProperties, useId, useEffect, useRef, useState } from 'react';
import { LiveCard } from './live';
import { Icon } from '../chat/icons';
import { personal, office, type Field, type Card } from './catalog';
import s from './settings.module.css';

export type Draft = Record<string, string>;
type Props = { draft: Draft; change: (key: string, value: string, initial: string) => void };
const roles = ['Owner', 'Administrator', 'Member'];
function PermissionMatrix({ draft, change }: Props) {
  return (
    <div className={s.scroll}>
      <table>
        <thead>
          <tr>
            <th>Permission</th>
            {roles.map((x) => (
              <th scope="col" key={x}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[
            'Workspace administration · Manage teams',
            'Recruitment · Post jobs',
            'Communication · Create channels',
            'Marketplace · Approve listings',
            'AI · Use translation',
            'Billing · Review invoices',
          ].map((x) => (
            <tr key={x}>
              <th scope="row">{x}</th>
              {roles.map((role) => {
                const key = role + ' ' + x;
                return (
                  <td key={key} data-role={role}>
                    <input
                      type="checkbox"
                      aria-label={key}
                      checked={!!draft[key]}
                      onChange={(e) => change(key, e.target.checked ? 'yes' : '', '')}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Help({ business }: { business: boolean }) {
  const [q, set] = useState('');
  const matches = (business ? office : personal)
    .slice(0, -1)
    .flatMap((p) => p.cards.map((c) => ({ p, c })))
    .filter(({ p, c }) =>
      [p.title, c.title, ...c.fields.map((x) => x.label)]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    );
  return (
    <div className={s.stack}>
      <input
        type="search"
        aria-label="Search Help Center"
        placeholder="Find a setting or topic"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {q.trim() ? (
        matches.length ? (
          matches.map(({ p, c }) => (
            <a key={p.id + c.title} href={(business ? '#office/' : '#personal/') + p.id}>
              {p.title} · {c.title} →
            </a>
          ))
        ) : (
          <p>No matching topics. Try another keyword.</p>
        )
      ) : (
        <div className={s.stack}>
          {matches
            .filter(
              ({ p }) =>
                (business
                  ? ['workspace', 'members', 'access']
                  : ['account', 'chat', 'privacy']
                ).includes(p.id) && p.cards[0]?.title,
            )
            .filter(({ p, c }) => c === p.cards[0])
            .map(({ p, c }) => (
              <details key={p.id}>
                <summary>{p.title}</summary>
                <p>
                  {p.description} Find{' '}
                  {c.fields
                    .slice(0, 2)
                    .map((f) => f.label.toLowerCase())
                    .join(' and ')}{' '}
                  under {c.title}.
                </p>
                <a href={(business ? '#office/' : '#personal/') + p.id}>Go to {p.title} →</a>
              </details>
            ))}
        </div>
      )}
    </div>
  );
}
const setupSteps: Record<string, string[]> = {
  'Set up two-factor authentication': [
    'Confirm your identity',
    'Scan a private QR code with an authenticator app',
    'Verify the code and save your recovery codes',
  ],
  'Set up a passkey': [
    'Confirm your identity',
    'Choose a device or password manager',
    'Approve the prompt on your device',
  ],
  'Create voice profile': [
    'Review voice consent',
    'Provide a voice sample',
    'Check the result before enabling your voice',
  ],
  'View device details': [
    'Device and operating system',
    'Last activity and location',
    'Sign-in method',
  ],
};
function Overlay({
  field,
  close,
  change,
}: {
  field: Field;
  close: () => void;
  change: Props['change'];
}) {
  const [mode, select] = useState('Connect');
  const label = field.label;
  const menus: Record<string, string[]> = {
    'Manage AI consent': ['Assistant context', 'Text translation', 'Speech processing'],
    'Data retention preferences': ['Automatic review', 'Manual review'],
    'Set AI spending limit': ['No budget selected', 'Request budget approval', 'Restrict usage'],
    'Invite members': ['Member', 'Administrator', 'Guest'],
    'Create custom role': ['Start with no permissions', 'Use member template'],
    'Create team': ['Open membership', 'By invitation'],
    'Review requirements': ['Registration proof', 'Business address', 'Signing authority'],
    'Manage trusted devices': ['Review trust period', 'Review sign-in requirements'],
    'Configure identity provider': ['Domain verification', 'Provider metadata', 'Access review'],
    'Upgrade plan': ['Compare usage limits', 'Compare renewal terms'],
    'Configure payouts': ['Review eligibility', 'Review payout schedule'],
    'Manage storage': ['Media', 'Files', 'Local cache'],
    'Manage payment methods': ['Review methods', 'Review default method'],
    'Connect application': ['Check publisher', 'Review permissions'],
    'Review retention policy': ['Retention window', 'Legal holds', 'Deletion review'],
    'Seller preferences': ['Start with drafts', 'Ask before publishing'],
    'Review integration': [
      'Read workspace metadata',
      'Manage shared files',
      'Review requested permissions',
    ],
    'Manage subscription': ['Plan options', 'Renewal preferences', 'Billing information'],
    'Delete selected personal data': ['Activity history', 'Saved items', 'Personal files'],
    'Delete workspace data': ['Shared files', 'Workspace metadata'],
  };
  const choices = label.startsWith('Export') ? ['JSON', 'CSV'] : menus[label];
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const danger = field.kind === 'confirm';
  return (
    <dialog
      ref={ref}
      className={field.kind === 'drawer' || field.kind === 'support' ? s.drawer : s.dialog}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className={s.stack}>
        <small>{danger ? 'Review action' : 'Preview only'}</small>
        <h2 id="dialog-title">
          {field.label}
          {danger ? '?' : ''}
        </h2>
        <p>{field.detail}</p>
        {[
          'Assign members',
          'Assign manager',
          'Manage trusted devices',
          'View device details',
          'Resend invitation',
          'Remove member',
          'Revoke invitation',
          'Edit team',
          'Edit department',
        ].includes(label) && <div className={s.empty}>No connected records to select</div>}
        {field.kind === 'connection' && (
          <>
            <div className={s.actions}>
              {['Connect', 'Disconnect'].map((x) => (
                <button aria-pressed={mode === x} key={x} onClick={() => select(x)}>
                  {x}
                </button>
              ))}
            </div>
            <p>
              {mode === 'Connect'
                ? 'Verify your identity and authorize this provider.'
                : 'Verify another sign-in method before disconnecting.'}
            </p>
          </>
        )}
        {choices &&
          choices.map((x) => (
            <label key={x}>
              <input
                type={danger || label === 'Manage AI consent' ? 'checkbox' : 'radio'}
                name="choice"
              />{' '}
              {x}
            </label>
          ))}
        {label === 'Set AI spending limit' && (
          <label>
            Monthly limit (sample USD) <input type="number" min={0} />
          </label>
        )}
        {label === 'Custom wallpaper' && (
          <div className={s.actions}>
            {['Gradient', 'Dots', 'Grid'].map((x) => (
              <button
                key={x}
                onClick={() => {
                  change('Wallpaper', x, 'Plain');
                  close();
                }}
              >
                {x}
              </button>
            ))}
          </div>
        )}
        {label === 'View device details' && <Device />}
        {label === 'Manage storage' && <p>Cloud · Media · Files — no breakdown available</p>}
        {label === 'View blocked users' && (
          <div className={s.empty}>
            <Icon name="shield" />
            No blocked user records to display
          </div>
        )}
        {[
          'Preview voice',
          'Record voice sample',
          'Preview sound',
          'Test microphone',
          'Test speaker',
        ].includes(label) && <Wave />}
        {label === 'Test camera' && (
          <div className={s.empty}>
            <Icon name="video" />
            Camera off
          </div>
        )}
        {/^Create (team|department|custom role)|^Edit (team|department)/.test(label) && (
          <label>
            Example name <input type="text" maxLength={50} />
          </label>
        )}
        {field.kind === 'support' && (
          <p>This draft is discarded when you close the panel. Leave out sensitive details.</p>
        )}
        {danger && <p className={s.warning}>Confirmation is disabled. Nothing will be changed.</p>}
        {setupSteps[field.label] && (
          <ol className={s.steps}>
            {setupSteps[field.label]?.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        {field.kind === 'support' && (
          <textarea aria-label="Draft" placeholder="Describe your request" rows={6} />
        )}
        <p className={s.badge}>Service unavailable</p>
        <div className={s.actions}>
          <button onClick={close}>Cancel</button>
          <button disabled>
            {danger
              ? 'Confirm'
              : field.kind === 'connection'
                ? mode
                : field.kind === 'support'
                  ? 'Send'
                  : 'Continue'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
const accents: Record<string, string> = {
  Sapphire: '#155ac0',
  Teal: '#006f6a',
  Violet: '#7040bc',
  Indigo: '#3e48b0',
  Rose: '#aa345a',
  Amber: '#96500a',
};
const voiceModes = [
  { icon: 'mic', text: 'Translate speech in the original speaker’s authorized personal voice.' },
  { icon: 'broadcast', text: 'Hear translated speech in a neutral synthetic voice.' },
  { icon: 'fileText', text: 'Keep the original audio and read translated captions.' },
] as const;

function Wave() {
  return (
    <span className={s.wave} aria-label="Illustrative waveform" role="img">
      {Array.from({ length: 52 }, (_, i) => (
        <i
          key={i}
          style={{ height: 12 + Math.abs(Math.sin(i * 0.36) * Math.cos(i * 1.7)) * 86 + '%' }}
        />
      ))}
    </span>
  );
}
function Device() {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const browser = ['Edg', 'Firefox', 'Chrome', 'Safari'].find((x) => ua.includes(x));
  const system = ua.match(/Android|iPhone|iPad|Mac OS X|Windows|Linux/)?.[0];
  return (
    <dl className={s.metrics}>
      {Object.entries({
        'Device type': /Mobi/.test(ua) ? 'Mobile browser' : 'Unknown',
        'Operating system': system,
        Browser: browser === 'Edg' ? 'Edge' : browser,
        'Current session': 'Unverified',
        'Last activity': 'Unavailable',
      }).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? 'Unknown'}</dd>
        </div>
      ))}
    </dl>
  );
}
function Formatting({ draft: d }: { draft: Draft }) {
  const date = new Date('2026-06-18T14:35:00Z');
  const zone = d['Time zone'] ?? 'Asia/Yerevan';
  const [day, month, year] = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'short',
    timeZone: zone,
  })
    .format(date)
    .split('/');
  const time = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: d.Clock === '12-hour',
    timeZone: zone,
  }).format(date);
  const amount = new Intl.NumberFormat(
    d['Number format'] === '1.234,56'
      ? 'de-DE'
      : d['Number format'] === '1 234,56'
        ? 'fr-FR'
        : 'en-US',
    { style: 'currency', currency: d.Currency?.slice(0, 3) ?? 'AMD', currencyDisplay: 'code' },
  ).format(1234.56);
  return (
    <output className={s.example}>
      {d['Date format'] === 'YYYY-MM-DD'
        ? [year, month, day].join('-')
        : d['Date format'] === 'MM/DD/YYYY'
          ? [month, day, year].join('/')
          : [day, month, year].join('/')}{' '}
      · {time} · {amount}
    </output>
  );
}
function LivePreview({ draft: d, appearance }: { draft: Draft; appearance: boolean }) {
  const size = appearance
    ? Number(d['Text scaling'] ?? 100)
    : d['Message text size'] === 'Small'
      ? 88
      : d['Message text size'] === 'Large'
        ? 120
        : 100;
  return (
    <div
      className={s.sample}
      data-mode={appearance ? (d['Preview theme'] ?? 'Light') : undefined}
      data-bg={d.Wallpaper}
      data-compact={d['Interface density'] === 'Compact'}
      data-motion={!!d['Animate preview'] && !d['Reduced motion']}
      data-contrast={!!d['High contrast']}
      data-square={d['Bubble shape'] === 'Square'}
      style={
        {
          fontSize: size + '%',
          '--tone': accents[d['Accent color'] ?? 'Sapphire'],
        } as CSSProperties
      }
    >
      {appearance && (
        <aside>
          <Icon name="home" />
          <Icon name="chat" />
          <Icon name="settings" />
          {d['Sidebar style'] !== 'Icons only' && (
            <div>
              <b>Messages</b>
              <p>Design team</p>
              <p>Project chat</p>
            </div>
          )}
        </aside>
      )}
      <div className={s.conversation}>
        <small>Illustrative conversation</small>
        <div>Can we meet tomorrow? {d['Show timestamps'] && <time>10:20</time>}</div>
        <div>
          <blockquote>Can we meet tomorrow?</blockquote>Yes, after lunch!{' '}
          {d['Show timestamps'] && <time>10:21</time>}
        </div>
        <span>{d['Default emoji reaction'] ?? '👍'}</span>
        <footer>
          <Icon name="paperclip" />
          Message…
          <Icon name="send" />
        </footer>
      </div>
    </div>
  );
}
function SearchPicker({
  options,
  label,
  value,
  set,
}: {
  options: string[];
  label: string;
  value: string;
  set: (v: string) => void;
}) {
  const [query, search] = useState('');
  const [open, toggle] = useState(false);
  const [index, highlight] = useState(0);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = options.filter((x) =>
    x.toLowerCase().replaceAll('_', ' ').includes(query.trim().toLowerCase().replaceAll('_', ' ')),
  );
  function close() {
    toggle(false);
    search('');
    highlight(0);
  }
  function pick(o: string) {
    set(o);
    input.current?.focus();
    close();
  }
  useEffect(() => {
    if (open) document.getElementById(id + index)?.scrollIntoView({ block: 'nearest' });
  }, [open, id, index]);
  return (
    <div
      className={s.picker}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={label}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && list[index] ? id + index : undefined}
        value={open ? query : value}
        placeholder={value}
        onFocus={() => toggle(true)}
        onClick={() => toggle(true)}
        onChange={(e) => {
          toggle(true);
          search(e.target.value);
          highlight(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            close();
            return;
          }
          if (e.key === 'Enter' && open && list[index]) {
            e.preventDefault();
            pick(list[index]);
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            toggle(true);
            highlight(
              Math.max(
                0,
                Math.min(list.length - 1, open ? index + (e.key === 'ArrowDown' ? 1 : -1) : 0),
              ),
            );
          }
        }}
      />
      {open && (
        <div id={id} role="listbox" aria-label={label}>
          {list.map((o, i) => (
            <button
              type="button"
              key={o}
              id={id + i}
              role="option"
              tabIndex={-1}
              data-active={index === i}
              aria-selected={value === o}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
            >
              {o}
            </button>
          ))}
          {!list.length && <p>No matching options</p>}
        </div>
      )}
    </div>
  );
}
function Control({ field: f, draft, change }: Props & { field: Field }) {
  const [open, show] = useState(false);
  const { label, kind, options } = f;
  const initial =
    kind === 'voice'
      ? 'Subtitles Only'
      : kind === 'radio'
        ? '1x'
        : ['multi', 'matrix', 'table'].includes(kind)
          ? ''
          : (options[0] ?? '');
  const value = draft[label] ?? initial;
  const set = (v: string) => change(label, v, initial);
  switch (kind) {
    case 'help':
      return <Help business={f.detail === 'Office'} />;
    case 'voice':
      return (
        <div className={s.modes} role="radiogroup" aria-label={label}>
          {options.map((o, i) => (
            <label key={o}>
              <span>
                <Icon name={voiceModes[i]!.icon} />
                <input type="radio" name={label} checked={value === o} onChange={() => set(o)} />
              </span>
              <strong>{o}</strong>
              <p>{voiceModes[i]!.text}</p>
            </label>
          ))}
        </div>
      );
    case 'exchange':
      return (
        <div className={s.exchange}>
          <b>Future example · Personal AI Voice</b>
          <div>Speaker A · English → Armenian for B</div>
          <div>Speaker B · Armenian → English for A</div>
          <p>Each listener hears the other speaker’s authorized voice in their own language.</p>
        </div>
      );
    case 'meter':
      return <div className={s.meter}>Input inactive</div>;
    case 'wave':
      return <Wave />;
    case 'camera':
      return (
        <div className={s.empty}>
          <Icon name="video" />
          Camera off
        </div>
      );
    case 'format':
      return <Formatting draft={draft} />;
    case 'device':
      return <Device />;
    case 'steps':
      return (
        <ol className={s.steps}>
          <li>Check eligibility</li>
          <li>Prepare documents</li>
          <li>Submit for review</li>
          <li>Receive a decision</li>
        </ol>
      );
    case 'reset':
      return (
        <button onClick={() => change('Wallpaper', 'Plain', 'Plain')}>Reset background</button>
      );
    case 'link':
      return <a href={f.detail}>{label} →</a>;
    case 'matrix':
      return <PermissionMatrix draft={draft} change={change} />;
    case 'table':
      return (
        <div className={s.scroll}>
          <table aria-label={label}>
            <thead>
              <tr>
                {options.map((x) => (
                  <th scope="col" key={x}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={options.length}>
                  <div className={s.empty}>
                    <Icon name="archive" />
                    No records available
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      );
    case 'usage':
      return (
        <span className={s.usage}>
          <Icon name="layers" />
          No usage data
        </span>
      );
    case 'status':
      return (
        <span className={s.badge} tabIndex={0}>
          Unavailable
          <span role="tooltip" className={s.tip}>
            This preview has no connection to live data.
          </span>
        </span>
      );
    case 'appearance':
    case 'preview':
      return <LivePreview draft={draft} appearance={kind === 'appearance'} />;
    case 'date':
    case 'search':
    case 'text':
    case 'time':
      return (
        <input
          aria-label={label}
          type={kind}
          disabled={kind === 'time' && !draft['Use schedule']}
          maxLength={80}
          value={value}
          onChange={(e) => set(e.target.value)}
        />
      );
    case 'slider':
      return (
        <div className={s.actions}>
          <input
            type="range"
            min={label === 'Notification volume' ? 0 : 80}
            max={label === 'Notification volume' ? 100 : 150}
            step="5"
            aria-label={label}
            value={value}
            onChange={(e) => set(e.target.value)}
          />
          <output>{value}%</output>
        </div>
      );
    case 'language':
      return <SearchPicker {...{ label, options, value, set }} />;
    case 'select':
      return (
        <select aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    case 'switch':
    case 'consent': {
      const disabled = label === 'Animate preview' && !!draft['Reduced motion'];
      return (
        <input
          type="checkbox"
          role={kind === 'switch' ? 'switch' : undefined}
          aria-label={label}
          disabled={disabled}
          checked={!disabled && !!value}
          onChange={(e) => set(e.target.checked ? 'on' : '')}
        />
      );
    }
    case 'radio':
    case 'multi':
      return (
        <div role="group" aria-label={label} className={s.options}>
          {options.map((o) => {
            const multi = kind === 'multi',
              selected = value.split('|').filter(Boolean);
            return (
              <label key={o}>
                <input
                  type={multi ? 'checkbox' : 'radio'}
                  name={label}
                  checked={multi ? selected.includes(o) : value === o}
                  onChange={(e) =>
                    set(
                      multi
                        ? (e.target.checked
                            ? [...selected, o]
                            : selected.filter((x) => x !== o)
                          ).join('|')
                        : o,
                    )
                  }
                />
                {o}
              </label>
            );
          })}
        </div>
      );
    case 'wallpaper':
    case 'palette':
    case 'segments':
    case 'themes':
      return (
        <div className={s.actions} role="group" aria-label={label}>
          {options.map((o) => (
            <button key={o} aria-pressed={value === o} onClick={() => set(o)}>
              {kind === 'themes' && (
                <i data-mode={o}>
                  <span />
                  <span />
                  <span />
                </i>
              )}
              {kind === 'wallpaper' && <i data-bg={o} />}
              {kind === 'palette' && (
                <span className={s.swatch} style={{ background: accents[o] }} />
              )}
              {o}
            </button>
          ))}
        </div>
      );
    default:
      return (
        <>
          <button
            aria-haspopup="dialog"
            aria-label={kind === 'connection' ? 'Manage ' + label + ' connection' : label}
            onClick={() => show(true)}
          >
            {kind === 'connection' ? 'Manage connection' : label} <span aria-hidden="true">›</span>
          </button>
          {open && <Overlay change={change} field={f} close={() => show(false)} />}
        </>
      );
  }
}
export function SettingsCard({ card, ...props }: Props & { card: Card }) {
  return (
    <section
      className={s.card}
      data-wide={
        ['sessions', 'members', 'invites', 'audit', 'support'].includes(card.live ?? '') ||
        card.fields.some((f) =>
          ['table', 'matrix', 'voice', 'appearance', 'help', 'preview'].includes(f.kind),
        )
      }
      data-support={card.fields[0]?.kind === 'support'}
      data-danger={card.title === 'Danger Zone'}
    >
      <h2>
        <span className={s.tile}>
          <Icon name={card.icon} />
        </span>
        {card.title}
        {card.live && <span className={s.live}>Live</span>}
      </h2>
      {card.live && <LiveCard kind={card.live} />}
      {card.fields.map((f) => (
        <div key={f.label} className={s.row} data-kind={f.kind}>
          {!['link', 'reset', 'help', 'voice', 'exchange'].includes(f.kind) &&
            (!['action', 'drawer', 'confirm', 'support'].includes(f.kind) || f.detail) && (
              <div className={s.copy}>
                {f.icon && <Icon name={f.icon} />}
                <div>
                  {!['action', 'drawer', 'confirm', 'support'].includes(f.kind) && (
                    <strong>{f.label}</strong>
                  )}
                  {f.detail && <p>{f.detail}</p>}
                </div>
              </div>
            )}
          <Control field={f} {...props} />
        </div>
      ))}
    </section>
  );
}
