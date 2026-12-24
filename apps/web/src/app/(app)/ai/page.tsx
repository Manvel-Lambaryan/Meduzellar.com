import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Assistant } from './assistant';

export const metadata: Metadata = { title: 'AI Assistant · Meduzellar' };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Assistant />
    </Suspense>
  );
}
