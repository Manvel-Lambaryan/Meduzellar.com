import type { Metadata } from 'next';
import { Suspense } from 'react';
import { JoinMeeting } from './join';

export const metadata: Metadata = { title: 'Join meeting · Meduzellar' };

export default function Page() {
  return (
    <Suspense>
      <JoinMeeting />
    </Suspense>
  );
}
