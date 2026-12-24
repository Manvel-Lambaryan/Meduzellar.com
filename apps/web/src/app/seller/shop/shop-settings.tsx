'use client';

/**
 * Shop settings (PDF 10.10): the details every page of the shop shows. Saving changes the
 * draft; visitors see it after publishing.
 */
import { useRef, type FormEvent } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { toast } from '../../../components/shell/toast';
import { Button, Switch } from '../../../components/shell/ui';
import {
  editDraft,
  saveDraft,
  themeNames,
  type ShopDoc,
  type ShopTheme,
} from '../../../demo/shop-studio';
import { Mark } from '../../shop/storefront';
import { StudioFrame, tabHref } from './frame';
import type { Studio } from './sample-studio';
import styles from './shop-settings.module.css';

const keys = [
  'name',
  'slug',
  'tagline',
  'email',
  'location',
  'theme',
  'followTheme',
  'messages',
  'followButton',
] as const;
export type Details = Pick<ShopDoc, (typeof keys)[number]>;

const detailsOf = (doc: ShopDoc): Details =>
  Object.fromEntries(keys.map((key) => [key, doc[key]])) as Details;

/** What keeps a value from being saved, by field. */
function problemsOf(value: Details) {
  return {
    name: value.name.trim() ? '' : 'Give the shop a name.',
    slug: /^(?=.{3,40}$)[a-z0-9]+(-[a-z0-9]+)*$/.test(value.slug)
      ? ''
      : 'Use 3 to 40 lowercase letters, numbers and single hyphens.',
    email:
      !value.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)
        ? ''
        : 'Enter an email address, like hello@example.com.',
  };
}

export function ShopSettings({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const form = useRef<HTMLFormElement>(null);
  const draft = detailsOf(studio.state.draft);
  const value: Details = { ...draft, ...studio.details };
  const changed = keys.some((key) => value[key] !== draft[key]);
  const problems = problemsOf(value);

  const set = <K extends keyof Details>(key: K, next: Details[K]) =>
    studio.setDetails({ ...studio.details, [key]: next });
  const discard = () => {
    if (!changed) return toast('There is nothing to discard.');
    studio.setDetails({});
    toast('Your changes were discarded.');
  };
  const save = (event?: FormEvent) => {
    event?.preventDefault();
    if (!changed) return toast('There is nothing to save.');
    const wrong = (Object.keys(problems) as (keyof typeof problems)[]).find((key) => problems[key]);
    if (wrong) {
      form.current?.querySelector<HTMLElement>(`[name="${wrong}"]`)?.focus();
      return toast(problems[wrong]);
    }
    editDraft((doc) => ({ ...doc, ...value, name: value.name.trim() }));
    saveDraft();
    studio.setDetails({});
    toast('Saved to your draft. Publish to change the live shop.');
  };

  const text = (
    key: 'name' | 'slug' | 'email' | 'location' | 'tagline',
    label: string,
    options: { help?: string; prefix?: string; area?: boolean; type?: string } = {},
  ) => {
    const problem = key in problems ? problems[key as keyof typeof problems] : '';
    const shared = {
      id: `shop-${key}`,
      name: key,
      value: value[key],
      'aria-invalid': problem ? true : undefined,
      'aria-describedby': problem || options.help ? `shop-${key}-help` : undefined,
    };
    return (
      <div className={styles.field}>
        <label htmlFor={shared.id}>
          {label}
          {phone && options.prefix ? `, ${options.prefix}` : ''}
        </label>
        {options.area ? (
          <textarea {...shared} rows={2} onChange={(event) => set(key, event.target.value)} />
        ) : (
          <span className={styles.box}>
            {options.prefix && !phone ? <span aria-hidden="true">{options.prefix}</span> : null}
            <input
              {...shared}
              type={options.type ?? 'text'}
              onChange={(event) => set(key, event.target.value)}
            />
          </span>
        )}
        {problem || options.help ? (
          <p id={`shop-${key}-help`} data-bad={problem ? true : undefined}>
            {problem || options.help}
          </p>
        ) : null}
      </div>
    );
  };

  const toggle = (
    key: 'followTheme' | 'messages' | 'followButton',
    title: string,
    note: string,
  ) => (
    <div className={styles.toggle}>
      <div>
        <strong>{title}</strong>
        <p>{note}</p>
      </div>
      <Switch checked={value[key]} label={title} onChange={(next) => set(key, next)} />
    </div>
  );

  return (
    <StudioFrame
      tab="settings"
      name={studio.live.name}
      live={studio.liveLabel}
      status={
        changed ? { label: 'Unsaved changes', tone: 'warn' } : { label: 'No changes', tone: 'ok' }
      }
      actions={
        <>
          <Button onClick={discard}>Discard changes</Button>
          <Button kind="primary" onClick={() => save()}>
            Save changes
          </Button>
        </>
      }
      phone={{
        title: 'Shop settings',
        sub: 'These details appear on all three pages',
        back: tabHref('overview'),
      }}
      bottom={
        phone ? (
          <>
            <Button size="lg" onClick={discard}>
              Discard changes
            </Button>
            <Button kind="primary" size="lg" onClick={() => save()}>
              Save changes
            </Button>
          </>
        ) : undefined
      }
    >
      <div className={styles.settings}>
        <form ref={form} className={styles.form} onSubmit={save} noValidate>
          <header>
            <h1>Shop settings</h1>
            <p>These details appear on all three pages.</p>
          </header>

          <section aria-labelledby="details-title">
            <h2 id="details-title">Shop details</h2>
            <div className={styles.grid}>
              {text('name', 'Shop name')}
              {text('slug', 'Shop address', {
                prefix: '/shop/',
                help: 'Changing it breaks links people already have.',
              })}
            </div>
            {text('tagline', 'Short description', {
              help: 'Shown under the shop name and in search.',
              area: phone,
            })}
            <div className={styles.grid}>
              {text('email', 'Support email', { type: 'email' })}
              {text('location', 'Location')}
            </div>
          </section>

          <section aria-labelledby="appearance-title" className={styles.appearance}>
            <h2 id="appearance-title">Appearance</h2>
            <div className={styles.colours} role="radiogroup" aria-label="Accent colour">
              {(Object.keys(themeNames) as ShopTheme[]).map((theme) => (
                <label key={theme} data-theme-choice={theme}>
                  <input
                    type="radio"
                    name="theme"
                    value={theme}
                    checked={value.theme === theme}
                    onChange={() => set('theme', theme)}
                  />
                  <i aria-hidden="true" />
                  {themeNames[theme]}
                </label>
              ))}
            </div>
            <p className={styles.note}>All three keep white button text readable.</p>
            {toggle(
              'followTheme',
              'Follow the visitor’s theme',
              'Pages switch between Midnight, Light and Dark with the visitor.',
            )}
          </section>

          <section aria-labelledby="visitors-title" className={styles.visitors}>
            <h2 id="visitors-title">Visitors</h2>
            {toggle(
              'messages',
              'Messages from visitors',
              'A button on your shop opens a conversation with you.',
            )}
            {toggle(
              'followButton',
              'Follow button',
              'Visitors can follow your shop from its header.',
            )}
          </section>
        </form>

        <aside className={styles.aside} aria-label="How your shop header looks">
          <p>How your shop header looks</p>
          <div className={styles.header} data-shop-theme={value.theme}>
            <div className={styles.who}>
              <Mark size={38} />
              <div>
                <strong>{value.name}</strong>
                <span>/shop/{value.slug}</span>
              </div>
              {value.followButton ? <span className={styles.follow}>Follow</span> : null}
            </div>
            <div className={styles.about}>
              {value.tagline ? <p>{value.tagline}</p> : null}
              <small>{[value.location, value.email].filter(Boolean).join(', ')}</small>
              <div>
                <span className={styles.primary}>Explore products</span>
                {value.messages ? <span className={styles.message}>Message</span> : null}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </StudioFrame>
  );
}
