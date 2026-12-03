import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Meduzellar Platform — foundation',
  icons: { icon: { url: '/brand/welcome/favicon.svg', type: 'image/svg+xml' } },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
