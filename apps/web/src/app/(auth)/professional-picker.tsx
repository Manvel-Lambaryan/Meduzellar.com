'use client';

import { useEffect, useState } from 'react';
import {
  network,
  readRegistrationChoice,
  saveRegistrationChoice,
  type RegistrationChoice,
} from '../../components/professional-profile';
import { api } from './api';
import styles from './auth.module.css';
import { Dropdown } from './dropdown';

type Term = { code: string; labels: { en: string }; active: boolean };
type Taxonomy = {
  statuses: Term[];
  categories: Term[];
  specializations: Array<Term & { category: string }>;
  limits: { specializations: number };
};

/**
 * Optional professional choice on the sign-up form (B-03a, User accounts only). An account that
 * is not active has no profile, so the choice waits in this tab until activation.
 */
export function ProfessionalPicker() {
  const [taxonomy, setTaxonomy] = useState<Taxonomy | null>(null);
  const [choice, setChoice] = useState<RegistrationChoice>({ status: null, specializations: [] });

  useEffect(() => {
    let live = true;
    // Unavailable (feature off, offline): the form simply has no professional fields.
    void api<Taxonomy>(network('taxonomy')).then((result) => {
      if (!live || !result.ok) return;
      setTaxonomy(result.data);
      setChoice((current) => readRegistrationChoice() ?? current);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!taxonomy) return null;

  function update(next: RegistrationChoice) {
    setChoice(next);
    saveRegistrationChoice(next);
  }

  const name = (code: string) => {
    const item = taxonomy!.specializations.find((entry) => entry.code === code);
    if (!item) return code;
    if (item.labels.en !== 'Other') return item.labels.en;
    const category = taxonomy!.categories.find((entry) => entry.code === item.category);
    return `Other · ${category?.labels.en ?? item.category}`;
  };

  /** Picking a chosen specialization again removes it. */
  function toggle(code: string) {
    const rest = choice.specializations.filter((item) => item.code !== code);
    if (rest.length < choice.specializations.length) {
      update({ ...choice, specializations: rest });
      return;
    }
    const item = taxonomy!.specializations.find((entry) => entry.code === code);
    if (!item || rest.length >= taxonomy!.limits.specializations) return;
    update({ ...choice, specializations: [...rest, { code, category: item.category }] });
  }

  return (
    <fieldset className={styles.professional}>
      <legend>Professional profile (optional, private)</legend>
      <div className={styles.professionalFields}>
        <Dropdown
          label="Professional status"
          text={
            taxonomy.statuses.find((item) => item.code === choice.status)?.labels.en ??
            'Professional status'
          }
          icon="user"
          options={[
            { value: '', label: 'Not specified' },
            ...taxonomy.statuses.map((item) => ({ value: item.code, label: item.labels.en })),
          ]}
          selected={[choice.status ?? '']}
          onPick={(value) => update({ ...choice, status: value || null })}
        />
        <Dropdown
          label="Add a specialization"
          text="Add a specialization"
          icon="briefcase"
          search="Search specializations"
          multiple
          options={taxonomy.categories.flatMap((category) =>
            taxonomy.specializations
              .filter((item) => item.category === category.code)
              .map((item) => ({
                value: item.code,
                label: item.labels.en,
                group: category.labels.en,
              })),
          )}
          selected={choice.specializations.map((item) => item.code)}
          onPick={toggle}
        />
      </div>
      {choice.specializations.length ? (
        <ul>
          {choice.specializations.map((item) => (
            <li key={item.code}>
              <button
                type="button"
                aria-label={`Remove ${name(item.code)}`}
                onClick={() => toggle(item.code)}
              >
                {name(item.code)} <span aria-hidden="true">×</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </fieldset>
  );
}
