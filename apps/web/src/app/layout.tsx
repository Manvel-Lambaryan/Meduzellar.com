import type { Metadata } from 'next';
import { connection } from 'next/server';
import { TransitionCoordinator } from './transition-coordinator';
import './globals.css';

export const metadata: Metadata = {
  title: 'Meduzellar',
  icons: { icon: { url: '/brand/welcome/favicon.svg', type: 'image/svg+xml' } },
  // Pages are private by default. Only the public Coming Soon root opts in.
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Request-time rendering lets Next.js apply the per-request CSP nonce from src/proxy.ts.
  await connection();
  return (
    <html lang="en">
      <body>
        <TransitionCoordinator>{children}</TransitionCoordinator>
      </body>
    </html>
  );
}
