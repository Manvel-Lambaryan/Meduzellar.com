'use client';

import { useRouter } from 'next/navigation';
import { useCallback, type ReactNode } from 'react';
import { SiteHeader } from '../../components/site-header/site-header';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { generalMessage, type ApiError } from '../(auth)/api';
import auth from '../(auth)/auth.module.css';
import styles from './seller.module.css';

export type Search = { value: string; onChange: (value: string) => void };

type Props = { children: ReactNode; search?: Search | undefined; className?: string | undefined };

function Page({ children, search, className = '' }: Props) {
  const { theme } = useTheme();
  return (
    <div className={`${auth.page} ${styles.page} ${className}`} data-theme={theme ?? 'system'}>
      <SiteHeader search={search} />
      <div className={styles.layout}>
        <div className={styles.column}>
          <main className={styles.main}>{children}</main>
        </div>
      </div>
    </div>
  );
}

export function SellerShell({ children, search, className }: Props) {
  return (
    <ThemeProvider>
      <Page search={search} className={className}>
        {children}
      </Page>
    </ThemeProvider>
  );
}

/**
 * What to do with a refused call: an ended session goes to sign-in; everything else is
 * explained in place, so there is never a redirect loop.
 */
export function useRefusal() {
  const router = useRouter();
  return useCallback(
    (status: number, error: ApiError): string => {
      if (status === 401) {
        router.replace('/login?outcome=expired');
        return '';
      }
      if (status === 403) return 'Selling is open to active personal (User) accounts only.';
      if (status === 404) return 'This product doesn’t exist, or selling isn’t available yet.';
      return generalMessage(error);
    },
    [router],
  );
}
