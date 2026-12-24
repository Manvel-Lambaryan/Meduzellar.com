'use client';

import Link from 'next/link';
import { useSyncExternalStore, type ComponentProps } from 'react';
import { api } from '../../app/(auth)/api';

/** Titles of the live catalog → their ids, read once per tab. */
let known: ReadonlyMap<string, string> | null = null;
let asked = false;
const listeners = new Set<() => void>();
const none: ReadonlyMap<string, string> = new Map();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!asked) {
    asked = true;
    void api<{ items: { id: string; title: string }[] }>('/api/v1/marketplace/catalog').then(
      (result) => {
        if (!result.ok) return;
        known = new Map(result.data.items.map((item) => [item.title.toLowerCase(), item.id]));
        listeners.forEach((run) => run());
      },
    );
  }
  return () => listeners.delete(listener);
}

/**
 * A sample product opens the existing product page when the live catalog has a product of that
 * name, and the Marketplace itself when it does not. There is no second product page.
 */
export function ProductLink({
  title,
  ...rest
}: { title: string } & Omit<ComponentProps<typeof Link>, 'href'>) {
  const catalog = useSyncExternalStore(
    subscribe,
    () => known ?? none,
    () => none,
  );
  const id = catalog.get(title.toLowerCase());
  return <Link {...rest} href={id ? `/marketplace/${encodeURIComponent(id)}` : '/marketplace'} />;
}
