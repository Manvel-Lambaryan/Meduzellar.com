'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AppShell, BackLink } from '../../../components/shell/app-shell';
import { Icon } from '../../../components/shell/icons';
import { ProductLink } from '../../../components/shell/product-link';
import { Avatar, Chips, Empty, cx, ui } from '../../../components/shell/ui';
import { search, searchKinds, type Hit, type SearchKind } from '../../../demo/search';
import styles from './search.module.css';

type Kind = 'All' | SearchKind;
const kinds: Kind[] = ['All', ...searchKinds];

function Result({ hit }: { hit: Hit }) {
  const body = (
    <>
      {hit.cover ? (
        <Image src={hit.cover} alt="" width={76} height={40} unoptimized className={styles.cover} />
      ) : hit.face ? (
        <Avatar face={hit.face} square={hit.face.square} />
      ) : (
        <span className={styles.tile}>
          <Icon name={hit.kind === 'Jobs' ? 'briefcase' : 'branch'} size={16} />
        </span>
      )}
      <span>
        <strong>{hit.title}</strong>
        {hit.text}
      </span>
      <Icon name="chevronRight" size={16} />
    </>
  );
  return hit.href ? (
    <Link href={hit.href}>{body}</Link>
  ) : (
    <ProductLink title={hit.title}>{body}</ProductLink>
  );
}

/** One search over everything public. The address keeps the words, so returning restores them. */
export function SearchPage() {
  // Read from the address as it is now: on Back, the page's first server answer is out of date.
  const address = useSearchParams();
  const [words, setWords] = useState(() => address.get('q') ?? '');
  const [only, setOnly] = useState<Kind>(
    () => kinds.find((item) => item === address.get('type')) ?? 'All',
  );
  const field = useRef<HTMLInputElement>(null);
  const phoneField = useRef<HTMLInputElement>(null);
  const hits = search(words).filter((hit) => only === 'All' || hit.kind === only);

  const [startedEmpty] = useState(() => !words);
  useEffect(() => {
    if (!startedEmpty) return;
    // Only one of the two fields is displayed; focusing the other does nothing.
    field.current?.focus();
    phoneField.current?.focus();
  }, [startedEmpty]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (words.trim()) params.set('q', words.trim());
    if (only !== 'All') params.set('type', only);
    const next = `/search${params.size ? `?${params}` : ''}`;
    if (next !== window.location.pathname + window.location.search)
      window.history.replaceState(null, '', next);
  }, [words, only]);

  const input = (ref: typeof field) => (
    <div className={styles.field} role="search">
      <Icon name="search" size={16} />
      <input
        ref={ref}
        type="search"
        aria-label="Search Meduzellar"
        placeholder="Search"
        value={words}
        maxLength={80}
        onChange={(event) => setWords(event.target.value)}
      />
      {words ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setWords('');
            ref.current?.focus();
          }}
        >
          <Icon name="close" size={16} />
        </button>
      ) : null}
    </div>
  );

  return (
    <AppShell
      bare
      phoneBar={
        <>
          <BackLink href="/home" last />
          <div className={styles.phoneField}>{input(phoneField)}</div>
        </>
      }
    >
      <div className={styles.page}>
        <h1>Search</h1>
        <div className={ui.deskOnly}>{input(field)}</div>
        <Chips
          label="Results"
          options={kinds}
          value={only}
          onChange={setOnly}
          className={styles.kinds}
        />
        {words.trim() ? (
          <p className={styles.count} role="status">
            {hits.length} {hits.length === 1 ? 'result' : 'results'}
          </p>
        ) : null}
        {searchKinds.map((group) => {
          const own = hits.filter((hit) => hit.kind === group);
          return own.length ? (
            <section key={group} className={styles.group} aria-label={group}>
              <h2>
                {group} <span>{own.length}</span>
              </h2>
              <ul>
                {own.map((hit) => (
                  <li key={hit.id}>
                    <Result hit={hit} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null;
        })}
        {words.trim() && !hits.length ? (
          <Empty title="No results" text="Try another word or another type." />
        ) : null}
        <p className={cx(styles.private)}>
          <Icon name="lock" size={14} />
          Private messages and CVs are never part of this search.
        </p>
      </div>
    </AppShell>
  );
}
