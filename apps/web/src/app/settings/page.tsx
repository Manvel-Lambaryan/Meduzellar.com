'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SiteHeader } from '../../components/site-header/site-header';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { NavigationRail } from '../chat/navigation-rail';
import { ChatProvider } from '../chat/chat-state';
import { Icon } from '../chat/icons';
import shell from '../chat/chat.module.css';
import { office, personal } from './catalog';
import { SettingsCard, type Draft } from './controls';
import s from './settings.module.css';

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
function SettingsLayout() {
  const { theme } = useTheme();
  const hash = useSyncExternalStore(
    subscribe,
    () => location.hash.slice(1),
    () => '',
  );
  const [context, id] = hash.split('/');
  // A fragment selects a mock screen only. The header does not expose workspace entitlements.
  const work = context === 'office';
  const group = work ? 'office' : 'personal';
  const pages = work ? office : personal;
  const selected = pages.find((p) => p.id === (work && id === 'governance' ? 'capacity' : id));
  const page = selected ?? pages[0]!;
  const [drafts, update] = useState<Record<string, Draft>>({});
  const [queries, search] = useState<Record<string, string>>({});
  const query = queries[group] ?? '';
  const draft = drafts[page.id] ?? {};
  const dirty = Object.keys(draft).length > 0;
  const visible = pages.filter((p) =>
    [p.title, p.description, ...p.cards.flatMap((c) => [c.title, ...c.fields.map((f) => f.label)])]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim()),
  );
  const main = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = selected ? main.current : nav.current;
    if (el && hash) {
      el.scrollTop = 0;
      if (selected)
        nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
      el.focus({ preventScroll: true });
    }
  }, [hash, selected]);
  function change(key: string, value: string, initial: string) {
    const next = { ...draft, [key]: value };
    if (value === initial) delete next[key];
    update({ ...drafts, [page.id]: next });
  }
  return (
    <div
      className={[shell.app, s.layout].join(' ')}
      data-theme={theme ?? 'system'}
      data-view="list"
    >
      <div className={shell.siteBar}>
        <SiteHeader />
      </div>
      <NavigationRail />
      <nav ref={nav} aria-label="Settings" tabIndex={-1} className={s.nav} data-open={!!selected}>
        <h1>
          <Icon name="settings" />
          Settings
        </h1>
        <p className={s.context}>{work ? 'Office · Development preview' : 'Personal settings'}</p>
        <label className={s.search}>
          <Icon name="search" />
          <input
            aria-label="Search settings"
            placeholder="Search settings"
            type="search"
            value={query}
            onChange={(e) => search({ ...queries, [group]: e.target.value })}
          />
        </label>
        {visible.map((p) => (
          <a
            className={s.category}
            key={p.id}
            href={'#' + group + '/' + p.id}
            aria-current={p === page ? 'page' : undefined}
          >
            <Icon name={p.icon} />
            {p.title}
            {Object.keys(drafts[p.id] ?? {}).length > 0 && (
              <span title="Unsaved preview" aria-label="Unsaved preview">
                ●
              </span>
            )}
          </a>
        ))}
        {!visible.length && <p>No matching settings</p>}
        {work ? (
          <a className={s.previewLink} href="#personal">
            Exit Office preview
          </a>
        ) : process.env.NODE_ENV === 'development' ? (
          <a className={s.previewLink} href="#office/workspace">
            Office development preview ↗
          </a>
        ) : null}
      </nav>
      <main tabIndex={-1} ref={main} className={s.main} data-open={!!selected}>
        <a className={s.back} href={'#' + group}>
          <Icon name="back" />
          All settings
        </a>
        <div className={s.heading}>
          <span className={s.tile}>
            <Icon name={page.icon} />
          </span>
          <div>
            <small>{work ? 'Office · Development preview' : 'Personal settings'}</small>
            <h1>{page.title}</h1>
            <p>{page.description}</p>
          </div>
        </div>
        <div className={s.bar}>
          <span role="status">
            <Icon name="info" />
            {dirty ? 'Unsaved preview' : 'Preview mode'} · Changes reset on reload.
            {page.cards.some((c) => c.live) && ' Cards marked Live are saved to your account.'}
          </span>
          <button disabled={!dirty} onClick={() => update({ ...drafts, [page.id]: {} })}>
            <Icon name="refresh" />
            {page.id === 'appearance' ? 'Reset to Default' : 'Reset preview'}
          </button>
        </div>
        <div className={s.cards} data-page={page.id} key={page.id}>
          {page.cards.map((card) => (
            <SettingsCard key={card.title} {...{ card, draft, change }} />
          ))}
        </div>
      </main>
    </div>
  );
}
export default function Settings() {
  return (
    <ThemeProvider>
      <ChatProvider>
        <SettingsLayout />
      </ChatProvider>
    </ThemeProvider>
  );
}
