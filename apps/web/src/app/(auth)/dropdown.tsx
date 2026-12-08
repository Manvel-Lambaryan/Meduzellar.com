'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import styles from './auth.module.css';
import { Icon, type icons } from './form-parts';

export type Option = { value: string; label: string; group?: string };

/**
 * A themed listbox in the manner of the country picker: Arrow keys, Home/End, Enter, Escape
 * and Tab. With `search` the box filters; with `multiple` the panel stays open while picking.
 */
export function Dropdown({
  label,
  text,
  icon,
  options,
  selected,
  onPick,
  search,
  multiple = false,
}: {
  label: string;
  /** What the closed control shows. */
  text: string;
  icon: keyof typeof icons;
  options: Option[];
  selected: string[];
  onPick: (value: string) => void;
  /** Placeholder of the search box; omitted for short lists. */
  search?: string;
  multiple?: boolean;
}) {
  const id = useId();
  const listId = `${id}list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const needle = query.trim().toLowerCase();
  const results = options.filter((option) =>
    `${option.label} ${option.group ?? ''}`.toLowerCase().includes(needle),
  );
  const optionId = (value: string) => `${listId}-${value}`;
  const current = results[Math.min(active, results.length - 1)];
  const activeId = open && current ? optionId(current.value) : undefined;
  const groups = [...new Set(results.map((option) => option.group ?? ''))];

  function show() {
    setQuery('');
    setActive(
      Math.max(
        0,
        options.findIndex((option) => selected.includes(option.value)),
      ),
    );
    setOpen(true);
  }

  function pick(value: string) {
    onPick(value);
    if (multiple) return;
    setOpen(false);
    button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    (searchBox.current ?? list.current)?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: 'nearest' });
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function onKey(event: KeyboardEvent) {
    const last = results.length - 1;
    const moves: Record<string, number> = {
      ArrowDown: Math.min(last, active + 1),
      ArrowUp: Math.max(0, active - 1),
      PageDown: Math.min(last, active + 8),
      PageUp: Math.max(0, active - 8),
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(next);
    } else if (event.key === 'Enter' || (event.key === ' ' && !search)) {
      event.preventDefault();
      if (current) pick(current.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div className={styles.dropdown} ref={root}>
      <button
        ref={button}
        type="button"
        className={styles.dropdownButton}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={text === label ? label : `${label}: ${text}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show();
          }
        }}
      >
        <Icon name={icon} />
        <span>{text}</span>
      </button>
      {open ? (
        <div className={styles.countryPanel}>
          {search ? (
            <input
              ref={searchBox}
              className={styles.countrySearch}
              type="search"
              role="combobox"
              aria-label={search}
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeId}
              placeholder={search}
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
            />
          ) : null}
          <ul
            ref={list}
            id={listId}
            role="listbox"
            aria-label={label}
            aria-multiselectable={multiple || undefined}
            aria-activedescendant={search ? undefined : activeId}
            tabIndex={search ? -1 : 0}
            className={styles.countryList}
            onKeyDown={search ? undefined : onKey}
          >
            {groups.map((group) => (
              <li key={group} role="presentation">
                {group ? (
                  <span className={styles.dropdownGroup} aria-hidden="true">
                    {group}
                  </span>
                ) : null}
                <ul role={group ? 'group' : 'presentation'} aria-label={group || undefined}>
                  {results.map((option, index) =>
                    (option.group ?? '') === group ? (
                      <li
                        key={option.value}
                        id={optionId(option.value)}
                        role="option"
                        aria-selected={selected.includes(option.value)}
                        data-active={index === active || undefined}
                        className={styles.dropdownOption}
                        onPointerMove={() => setActive(index)}
                        onPointerDown={(event) => event.preventDefault()}
                        onClick={() => pick(option.value)}
                      >
                        {option.label}
                      </li>
                    ) : null,
                  )}
                </ul>
              </li>
            ))}
          </ul>
          {results.length === 0 ? (
            <p className={styles.countryEmpty} role="status">
              No matches.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
