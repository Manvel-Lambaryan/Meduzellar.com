'use client';

/**
 * `/seller/shop`. With the Marketplace service it is the shop editor inside the studio frame;
 * without it, the approved Shop Studio on a local sample shop. Nothing in the sample is sent
 * or published anywhere.
 */
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ThemeProvider } from '../../../components/theme/theme';
import { api } from '../../(auth)/api';
import { marketplace, type Options } from '../seller';
import { tabs, type TabId } from './frame';
import { LiveStudio } from './live-studio';
import { SampleStudio } from './sample-studio';

export type ViewId = TabId | 'preview';

const isView = (value: string | null): value is ViewId =>
  value === 'preview' || tabs.some((tab) => tab.id === value);

function useStudioMode() {
  const [mode, setMode] = useState<'loading' | 'live' | 'sample'>('loading');
  useEffect(() => {
    let current = true;
    void api<Options>(marketplace('options')).then((result) => {
      // The editor explains any other refusal itself.
      if (current) setMode(!result.ok && result.status === 404 ? 'sample' : 'live');
    });
    return () => {
      current = false;
    };
  }, []);
  return mode;
}

function Studio() {
  const mode = useStudioMode();
  const wanted = useSearchParams().get('view');
  const view = isView(wanted) ? wanted : null;
  if (mode === 'loading')
    return (
      <p role="status" style={{ padding: '2rem' }}>
        Loading your studio…
      </p>
    );
  return mode === 'sample' ? (
    <SampleStudio view={view ?? 'overview'} />
  ) : (
    <LiveStudio view={view ?? 'builder'} />
  );
}

export function ShopStudio() {
  return (
    <ThemeProvider>
      <Studio />
    </ThemeProvider>
  );
}
