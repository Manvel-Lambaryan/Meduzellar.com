import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { CallProvider } from '../components/calls/call-provider';
import { realtimeOrigin } from '../server/realtime-origin';
import { TransitionCoordinator } from './transition-coordinator';
import './globals.css';

export const metadata: Metadata = {
  title: 'Meduzellar',
  icons: { icon: { url: '/brand/welcome/favicon.svg', type: 'image/svg+xml' } },
  // Pages are private by default. Only the public Coming Soon root opts in.
  robots: { index: false, follow: false },
};

// Copies the saved theme to <html> before first paint, so pages that render the
// OS theme on the server do not flash before hydration. Same key as ThemeProvider.
const themeScript =
  "try{var t=localStorage.getItem('welcome-theme');if(t==='light'||t==='dark'||t==='midnight')document.documentElement.dataset.theme=t}catch(e){}";

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // Request-time rendering lets Next.js apply the per-request CSP nonce from src/proxy.ts.
  await connection();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    // The theme script sets data-theme on <html> before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        {/* Voice calls (MA-DEC-036) ring and continue on every signed-in page. */}
        <CallProvider realtimeOrigin={realtimeOrigin()}>
          <TransitionCoordinator>{children}</TransitionCoordinator>
        </CallProvider>
      </body>
    </html>
  );
}
