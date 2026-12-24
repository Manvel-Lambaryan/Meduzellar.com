import type { Metadata } from 'next';
import { MyProfilePage } from '../profile';

export const metadata: Metadata = { title: 'My profile · Meduzellar' };

type Props = { searchParams: Promise<{ view?: string }> };

export default async function Page({ searchParams }: Props) {
  return <MyProfilePage visitor={(await searchParams).view === 'visitor'} />;
}
