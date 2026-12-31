'use client';

import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  network,
  onboardingStatus,
  type OnboardingState,
  home,
} from '../../components/professional-profile';
import { ThemeProvider, ThemeSwitcher, useTheme } from '../../components/theme/theme';
import { api, generalMessage, type ApiError } from '../(auth)/api';
import auth from '../(auth)/auth.module.css';
import { CategoryIcon } from './category-icon';
import styles from './onboarding.module.css';

type Term = { code: string; labels: { en: string }; active: boolean };
type Taxonomy = {
  statuses: Term[];
  levels: Term[];
  workArrangements: Term[];
  employmentTypes: Term[];
  categories: Term[];
  specializations: Array<Term & { category: string }>;
  skillGroups: Term[];
  skills: Array<Term & { groups: string[] }>;
  limits: { categories: number; specializations: number; skills: number };
};
type Selected = { code: string; level: string | null; primary: boolean };
type Draft = {
  status: string | null;
  categories: string[];
  specializations: Selected[];
  skills: string[];
  workArrangements: string[];
  employmentTypes: string[];
  openToWork: boolean;
  openToFreelance: boolean;
  openToCollaboration: boolean;
  /** MA-DEC-034: status, specializations and skills on the Messenger profile; off by default. */
  shareInMessenger: boolean;
  /** D10: the same details on Network; its own choice, off by default. */
  shareInNetwork: boolean;
};
type Profile = Draft & { onboardingState: OnboardingState; step: number; version: number };

const steps = [
  { short: 'Status', title: 'Tell us about yourself.' },
  { short: 'Directions', title: 'Choose your professional direction.' },
  { short: 'Specializations', title: 'Select your specializations.' },
  { short: 'Experience', title: 'Showcase your experience and skills.' },
  { short: 'Review', title: 'Your professional identity is ready.' },
];

const flags = [
  { key: 'openToWork', label: 'Open to Work' },
  { key: 'openToFreelance', label: 'Open to Freelance Projects' },
  { key: 'openToCollaboration', label: 'Open to Collaboration' },
] as const;

const toggle = (list: string[], code: string) =>
  list.includes(code) ? list.filter((item) => item !== code) : [...list, code];

const matches = (term: Term, query: string) =>
  term.labels.en.toLowerCase().includes(query.trim().toLowerCase());

/** The fields the API accepts, and nothing it only reports. */
const toDraft = (profile: Profile): Draft => ({
  status: profile.status,
  categories: profile.categories,
  specializations: profile.specializations,
  skills: profile.skills,
  workArrangements: profile.workArrangements,
  employmentTypes: profile.employmentTypes,
  openToWork: profile.openToWork,
  openToFreelance: profile.openToFreelance,
  openToCollaboration: profile.openToCollaboration,
  shareInMessenger: profile.shareInMessenger,
  shareInNetwork: profile.shareInNetwork ?? false,
});

function Choice({
  type = 'checkbox',
  name,
  checked,
  disabled,
  onChange,
  children,
}: {
  type?: 'checkbox' | 'radio';
  name?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  children: React.ReactNode;
}) {
  return (
    <label className={styles.choice}>
      <input type={type} name={name} checked={checked} disabled={disabled} onChange={onChange} />
      <span>{children}</span>
    </label>
  );
}

function Search({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      className={styles.search}
      aria-label={label}
      placeholder={label}
      value={value}
      maxLength={60}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function Flow() {
  const router = useRouter();
  const { theme } = useTheme();
  const heading = useRef<HTMLHeadingElement>(null);
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [version, setVersion] = useState(0);
  const [completed, setCompleted] = useState(false);
  const [step, setStep] = useState(1);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  /** A refused call never loops: only an ended session goes to sign-in. */
  const leave = useCallback(
    (status: number) => {
      if (status === 401) router.replace('/login?outcome=expired');
      else if (status === 403) router.replace(home);
      else return false;
      return true;
    },
    [router],
  );

  const load = useCallback(async () => {
    setFailed(null);
    const audience = await onboardingStatus();
    if (audience?.audience === 'OFFICE') return router.replace(home);
    if (audience?.audience === 'UNDECIDED') return router.replace('/account/complete');
    const [catalog, profile] = await Promise.all([
      api<Taxonomy>(network('taxonomy')),
      api<Profile>(network('me/profile')),
    ]);
    if (!profile.ok) {
      if (!leave(profile.status)) setFailed(profile.error);
      return;
    }
    if (!catalog.ok) return setFailed(catalog.error);
    const done = profile.data.onboardingState === 'COMPLETED';
    setTaxonomy(catalog.data);
    setDraft(toDraft(profile.data));
    setVersion(profile.data.version);
    setCompleted(done);
    setStep(done ? steps.length : profile.data.step);
  }, [leave, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const ready = Boolean(taxonomy && draft);
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready, step]);

  async function save(nextStep: number): Promise<boolean> {
    if (!draft) return false;
    const result = await api<Profile>(network('me/profile'), {
      method: 'PATCH',
      ifMatch: version,
      body: { ...draft, step: nextStep },
    });
    if (result.ok) {
      setVersion(result.data.version);
      return true;
    }
    if (leave(result.status)) return false;
    if (result.status === 409) {
      await load();
      setMessage('Your profile changed in another window. We loaded the latest version.');
      return false;
    }
    setMessage(generalMessage(result.error));
    return false;
  }

  async function go(nextStep: number) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    if (await save(nextStep)) {
      setQuery('');
      setStep(nextStep);
    }
    setBusy(false);
  }

  async function finish(action: 'complete' | 'skip') {
    if (busy) return;
    setBusy(true);
    setMessage('');
    if (await save(step)) {
      const result = await api(network('me/profile/onboarding'), { body: { action } });
      if (result.ok) return router.replace(home);
      if (!leave(result.status)) setMessage(generalMessage(result.error));
    }
    setBusy(false);
  }

  const shell = (content: React.ReactNode) => (
    <div className={auth.page} data-theme={theme ?? 'system'}>
      <ThemeSwitcher className={auth.theme} />
      <main className={styles.main}>
        <Image
          className={styles.wordmark}
          src="/brand/welcome/wordmark.webp"
          alt="Meduzellar"
          width={720}
          height={100}
          unoptimized
        />
        {content}
      </main>
    </div>
  );

  if (!taxonomy || !draft) {
    return shell(
      <section className={styles.panel}>
        <h1>Define your professional identity.</h1>
        {failed ? (
          <>
            <p role="alert">{generalMessage(failed)}</p>
            <div className={styles.footer}>
              <button type="button" className={auth.textButton} onClick={() => router.push(home)}>
                Not now
              </button>
              <button type="button" className={styles.next} onClick={() => void load()}>
                Try again
              </button>
            </div>
          </>
        ) : (
          <p role="status">Loading your profile…</p>
        )}
      </section>,
    );
  }

  const update = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const categoryOf = new Map(taxonomy.specializations.map((item) => [item.code, item.category]));
  const label = (terms: Term[], code: string) =>
    terms.find((term) => term.code === code)?.labels.en ?? code;
  const picked = new Set(draft.specializations.map((item) => item.code));
  const specializationsFull = draft.specializations.length >= taxonomy.limits.specializations;
  const skillsFull = draft.skills.length >= taxonomy.limits.skills;
  const searching = query.trim().length > 0;

  function toggleCategory(code: string) {
    const categories = toggle(draft!.categories, code);
    update({
      categories,
      // Removing a direction removes its specializations with it.
      specializations: draft!.specializations.filter((item) =>
        categories.includes(categoryOf.get(item.code) ?? ''),
      ),
    });
  }

  function toggleSpecialization(code: string) {
    if (picked.has(code)) {
      update({ specializations: draft!.specializations.filter((item) => item.code !== code) });
      return;
    }
    const category = categoryOf.get(code)!;
    update({
      categories: draft!.categories.includes(category)
        ? draft!.categories
        : [...draft!.categories, category],
      specializations: [...draft!.specializations, { code, level: null, primary: false }],
    });
  }

  /** "Other" repeats in every direction, so its name carries the direction. */
  const specializationName = (code: string) => {
    const name = label(taxonomy.specializations, code);
    return name === 'Other'
      ? `Other · ${label(taxonomy.categories, categoryOf.get(code) ?? '')}`
      : name;
  };

  const specializationChoice = (code: string, text: string) => (
    <Choice
      key={code}
      checked={picked.has(code)}
      disabled={!picked.has(code) && specializationsFull}
      onChange={() => toggleSpecialization(code)}
    >
      {text}
    </Choice>
  );

  const selectedChips = (
    <div className={styles.selected}>
      <h2>
        Selected specializations ({draft.specializations.length}/{taxonomy.limits.specializations})
      </h2>
      {draft.specializations.length ? (
        <ul>
          {draft.specializations.map((item) => (
            <li key={item.code} data-primary={item.primary || undefined}>
              <button
                type="button"
                aria-pressed={item.primary}
                aria-label={`Primary specialization: ${specializationName(item.code)}`}
                title="Mark as primary"
                onClick={() =>
                  update({
                    specializations: draft.specializations.map((other) => ({
                      ...other,
                      primary: other.code === item.code && !item.primary,
                    })),
                  })
                }
              >
                {item.primary ? '★' : '☆'}
              </button>
              <span>{specializationName(item.code)}</span>
              <button
                type="button"
                aria-label={`Remove ${specializationName(item.code)}`}
                onClick={() => toggleSpecialization(item.code)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nothing selected yet. You can continue without a specialization.</p>
      )}
    </div>
  );

  const results = taxonomy.specializations.filter((item) => matches(item, query));
  const current = steps[step - 1]!;

  return shell(
    <section className={styles.panel} aria-busy={busy || undefined}>
      <ol className={styles.progress} aria-label="Profile progress">
        {steps.map((item, index) => (
          <li
            key={item.short}
            aria-current={index + 1 === step ? 'step' : undefined}
            data-done={index + 1 < step || undefined}
          >
            <span>{item.short}</span>
          </li>
        ))}
      </ol>
      <p className={styles.count}>
        Step {step} of {steps.length}
      </p>
      <h1 ref={heading} tabIndex={-1}>
        {current.title}
      </h1>
      {step === 1 ? (
        <p>
          Personalize your MEDUZELLAR experience and discover opportunities that match your
          professional interests. Everything here is optional and private.
        </p>
      ) : null}

      <div key={step} className={styles.step}>
        {step === 1 ? (
          <fieldset className={styles.cards}>
            <legend>Professional status</legend>
            {taxonomy.statuses.map((item) => (
              <Choice
                key={item.code}
                type="radio"
                name="status"
                checked={draft.status === item.code}
                onChange={() => update({ status: item.code })}
              >
                {item.labels.en}
              </Choice>
            ))}
          </fieldset>
        ) : null}

        {step === 2 ? (
          <>
            <Search
              label="Search directions and specializations"
              value={query}
              onChange={setQuery}
            />
            <fieldset className={styles.cards}>
              <legend>Professional directions</legend>
              {taxonomy.categories
                .filter(
                  (category) =>
                    matches(category, query) ||
                    results.some((item) => item.category === category.code),
                )
                .map((category) => (
                  <Choice
                    key={category.code}
                    checked={draft.categories.includes(category.code)}
                    onChange={() => toggleCategory(category.code)}
                  >
                    <CategoryIcon code={category.code} />
                    {category.labels.en}
                  </Choice>
                ))}
            </fieldset>
            {searching && results.length ? (
              <fieldset className={styles.chips}>
                <legend>Matching specializations</legend>
                {results
                  .slice(0, 24)
                  .map((item) => specializationChoice(item.code, specializationName(item.code)))}
              </fieldset>
            ) : null}
            {searching && !results.length ? <p role="status">No matches.</p> : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            {selectedChips}
            <Search label="Search all specializations" value={query} onChange={setQuery} />
            {taxonomy.categories
              .filter((category) => searching || draft.categories.includes(category.code))
              .map((category) => {
                const items = results.filter((item) => item.category === category.code);
                return items.length ? (
                  <fieldset key={category.code} className={styles.chips}>
                    <legend>{category.labels.en}</legend>
                    {items.map((item) => specializationChoice(item.code, item.labels.en))}
                  </fieldset>
                ) : null;
              })}
            {!searching && !draft.categories.length ? (
              <p>Go back to choose a direction, or search all specializations above.</p>
            ) : null}
          </>
        ) : null}

        {step === 4 ? (
          <>
            {draft.specializations.length ? (
              <fieldset className={styles.levels}>
                <legend>Experience level</legend>
                {draft.specializations.map((item) => (
                  <label key={item.code}>
                    <span>{specializationName(item.code)}</span>
                    <select
                      value={item.level ?? ''}
                      onChange={(event) =>
                        update({
                          specializations: draft.specializations.map((other) =>
                            other.code === item.code
                              ? { ...other, level: event.target.value || null }
                              : other,
                          ),
                        })
                      }
                    >
                      <option value="">Not specified</option>
                      {taxonomy.levels.map((level) => (
                        <option key={level.code} value={level.code}>
                          {level.labels.en}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </fieldset>
            ) : null}

            <div className={styles.selected}>
              <h2>
                Technical skills ({draft.skills.length}/{taxonomy.limits.skills})
              </h2>
              {draft.skills.length ? (
                <ul>
                  {draft.skills.map((code) => (
                    <li key={code}>
                      <span>{label(taxonomy.skills, code)}</span>
                      <button
                        type="button"
                        aria-label={`Remove ${label(taxonomy.skills, code)}`}
                        onClick={() => update({ skills: toggle(draft.skills, code) })}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Skills are optional.</p>
              )}
            </div>
            <Search label="Search skills" value={query} onChange={setQuery} />
            {taxonomy.skillGroups.map((group) => {
              const items = taxonomy.skills.filter(
                (item) => item.groups.includes(group.code) && matches(item, query),
              );
              return items.length ? (
                <details key={`${group.code}-${searching}`} open={searching}>
                  <summary>{group.labels.en}</summary>
                  <fieldset className={styles.chips} aria-label={group.labels.en}>
                    {items.map((item) => (
                      <Choice
                        key={item.code}
                        checked={draft.skills.includes(item.code)}
                        disabled={!draft.skills.includes(item.code) && skillsFull}
                        onChange={() => update({ skills: toggle(draft.skills, item.code) })}
                      >
                        {item.labels.en}
                      </Choice>
                    ))}
                  </fieldset>
                </details>
              ) : null;
            })}

            <h2>Work preferences (optional)</h2>
            {(
              [
                ['workArrangements', 'Workplace'],
                ['employmentTypes', 'Employment type'],
              ] as const
            ).map(([key, title]) => (
              <fieldset key={key} className={styles.chips}>
                <legend>{title}</legend>
                {taxonomy[key].map((item) => (
                  <Choice
                    key={item.code}
                    checked={draft[key].includes(item.code)}
                    onChange={() => update({ [key]: toggle(draft[key], item.code) })}
                  >
                    {item.labels.en}
                  </Choice>
                ))}
              </fieldset>
            ))}
            <fieldset className={styles.chips}>
              <legend>Availability</legend>
              {flags.map((flag) => (
                <Choice
                  key={flag.key}
                  checked={draft[flag.key]}
                  onChange={() => update({ [flag.key]: !draft[flag.key] })}
                >
                  {flag.label}
                </Choice>
              ))}
            </fieldset>
          </>
        ) : null}

        {step === 5 ? (
          <dl className={styles.review}>
            {[
              ['Status', draft.status ? label(taxonomy.statuses, draft.status) : '', 1],
              [
                'Directions',
                draft.categories.map((code) => label(taxonomy.categories, code)).join(', '),
                2,
              ],
              [
                'Specializations',
                draft.specializations
                  .map(
                    (item) =>
                      specializationName(item.code) +
                      (item.level ? ` — ${label(taxonomy.levels, item.level)}` : '') +
                      (item.primary ? ' (primary)' : ''),
                  )
                  .join(', '),
                3,
              ],
              ['Skills', draft.skills.map((code) => label(taxonomy.skills, code)).join(', '), 4],
              [
                'Work preferences',
                [
                  ...draft.workArrangements.map((code) => label(taxonomy.workArrangements, code)),
                  ...draft.employmentTypes.map((code) => label(taxonomy.employmentTypes, code)),
                  ...flags.filter((flag) => draft[flag.key]).map((flag) => flag.label),
                ].join(', '),
                4,
              ],
            ].map(([term, value, target]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value || 'Not specified'}</dd>
                <dd>
                  <button
                    type="button"
                    className={auth.textButton}
                    aria-label={`Edit ${term}`}
                    onClick={() => void go(Number(target))}
                  >
                    Edit
                  </button>
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {step === 5 ? (
          <fieldset className={styles.chips} aria-describedby="share-in-messenger-hint">
            <legend>Who else sees this</legend>
            <Choice
              checked={draft.shareInMessenger}
              onChange={() => update({ shareInMessenger: !draft.shareInMessenger })}
            >
              Show my status, specializations and skills on my Messenger profile
            </Choice>
            <Choice
              checked={draft.shareInNetwork}
              onChange={() => update({ shareInNetwork: !draft.shareInNetwork })}
            >
              Show them on my Network profile and next to my posts
            </Choice>
            <p id="share-in-messenger-hint">
              Each is off unless you switch it on, and one does not switch on the other. People who
              can find you there will see these details. Your work preferences and availability
              always stay private.
            </p>
          </fieldset>
        ) : null}
      </div>

      <p className={auth.status} role="status">
        {message}
      </p>
      <div className={styles.footer}>
        {step > 1 ? (
          <button type="button" className={styles.back} onClick={() => void go(step - 1)}>
            Back
          </button>
        ) : null}
        {completed ? null : (
          <button type="button" className={auth.textButton} onClick={() => void finish('skip')}>
            Skip for now
          </button>
        )}
        {step < steps.length ? (
          <button
            type="button"
            className={styles.next}
            disabled={busy}
            onClick={() => void go(step + 1)}
          >
            Continue
          </button>
        ) : (
          <button
            type="button"
            className={styles.next}
            disabled={busy}
            onClick={() => void finish('complete')}
          >
            {completed ? 'Save profile' : 'Complete Profile'}
          </button>
        )}
      </div>
    </section>,
  );
}

export function Onboarding() {
  return (
    <ThemeProvider>
      <Flow />
    </ThemeProvider>
  );
}
