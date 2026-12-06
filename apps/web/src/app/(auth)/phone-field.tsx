'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import styles from './auth.module.css';
import { Icon } from './form-parts';
import {
  countryOf,
  defaultCountry,
  resolvePhone,
  searchCountries,
  type CountryCode,
} from './phone';

/**
 * Phone number with a searchable international country picker; optional when `optional` is set.
 * The picker follows the WAI-ARIA combobox pattern: a search box that controls
 * a listbox, with Arrow keys, Enter, Escape and Tab.
 */
export function PhoneField({
  id,
  countryName,
  error,
  optional = false,
}: {
  id: string;
  /** Empty is allowed; the placeholder says so. */
  optional?: boolean;
  /** Form field name that carries the selected ISO country code. */
  countryName: string;
  error?: string | undefined;
}) {
  const panelId = useId();
  const listId = `${panelId}list`;
  const [iso, setIso] = useState<CountryCode>(defaultCountry);
  const [value, setValue] = useState('');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const phone = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const selected = countryOf(iso) ?? countryOf(defaultCountry)!;
  const results = open ? searchCountries(query) : [];
  const activeCountry = results[Math.min(active, results.length - 1)];
  const optionId = (code: string) => `${listId}-${code}`;

  function openPicker() {
    setQuery('');
    const index = searchCountries('').findIndex((country) => country.iso === iso);
    setActive(Math.max(0, index));
    setOpen(true);
  }

  function closePicker(focus: 'button' | 'phone' | 'none') {
    setOpen(false);
    if (focus === 'button') button.current?.focus();
    if (focus === 'phone') phone.current?.focus();
  }

  function choose(code: CountryCode) {
    setIso(code);
    closePicker('phone');
  }

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const activeId = activeCountry ? optionId(activeCountry.iso) : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    const last = results.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((index) => Math.min(last, index + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((index) => Math.max(0, index - 1));
        break;
      case 'PageDown':
        event.preventDefault();
        setActive((index) => Math.min(last, index + 8));
        break;
      case 'PageUp':
        event.preventDefault();
        setActive((index) => Math.max(0, index - 8));
        break;
      case 'Enter':
        event.preventDefault();
        if (activeCountry) choose(activeCountry.iso);
        break;
      case 'Escape':
        event.preventDefault();
        closePicker('button');
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  }

  // A valid number typed with "+", or one from another country sharing the dialing code,
  // moves the selection to its own country and shows it in national format.
  function settle() {
    const resolved = resolvePhone(iso, value);
    if (!resolved) return;
    setIso(resolved.country);
    setValue(resolved.national);
  }

  return (
    <div className={`${styles.field} ${styles.phone}`} ref={root}>
      <label htmlFor={id} className={styles.visuallyHidden}>
        {optional ? 'Phone number (optional)' : 'Phone number'}
      </label>
      <div className={styles.control} data-invalid={error ? true : undefined}>
        <Icon name="phone" />
        <input
          ref={phone}
          id={id}
          name={id}
          className={styles.input}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          maxLength={24}
          placeholder={optional ? 'Phone Number (optional)' : 'Phone Number'}
          required={!optional}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={settle}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <input type="hidden" name={countryName} value={iso} />
        <button
          ref={button}
          type="button"
          className={styles.countryButton}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          aria-label={`Country: ${selected.name} ${selected.dialCode}`}
          onClick={() => (open ? closePicker('none') : openPicker())}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              openPicker();
            }
          }}
        >
          <span aria-hidden="true">{selected.flag}</span>
          <span>{selected.dialCode}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </button>
      </div>
      {open ? (
        <div id={panelId} className={styles.countryPanel}>
          <input
            ref={search}
            className={styles.countrySearch}
            type="search"
            role="combobox"
            aria-label="Search countries by name or code"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder="Search country or code"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
          />
          <ul id={listId} role="listbox" aria-label="Countries" className={styles.countryList}>
            {results.map((country, index) => (
              <li
                key={country.iso}
                id={optionId(country.iso)}
                role="option"
                aria-selected={country.iso === iso}
                data-active={index === active || undefined}
                className={styles.countryOption}
                onPointerMove={() => setActive(index)}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(country.iso)}
              >
                <span aria-hidden="true">{country.flag}</span>
                <span>{country.name}</span>
                <span className={styles.countryCode}>{country.dialCode}</span>
              </li>
            ))}
          </ul>
          {results.length === 0 ? (
            <p className={styles.countryEmpty} role="status">
              No country matches “{query.trim()}”.
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
