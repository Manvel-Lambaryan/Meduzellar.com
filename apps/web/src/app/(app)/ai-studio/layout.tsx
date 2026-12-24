import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { StudioShell } from './shell';

export const metadata: Metadata = { title: 'AI Studio · Meduzellar' };

export default function Layout({ children }: { children: ReactNode }) {
  return <StudioShell>{children}</StudioShell>;
}
