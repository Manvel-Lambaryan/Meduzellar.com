import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SignedIn } from './guard';

export const metadata: Metadata = {
  title: 'Meduzellar',
  robots: { index: false, follow: false },
};

// Lets the phone bars reach the screen edges; they pad themselves with the safe-area insets.
export const viewport: Viewport = { viewportFit: 'cover' };

export default function AppLayout({ children }: { children: ReactNode }) {
  return <SignedIn>{children}</SignedIn>;
}
