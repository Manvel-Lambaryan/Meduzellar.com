import type { Metadata } from 'next';
import { EditProfile } from '../../edit';

export const metadata: Metadata = { title: 'Edit profile · Meduzellar' };

type Props = { searchParams: Promise<{ section?: string }> };

export default async function Page({ searchParams }: Props) {
  return <EditProfile open={(await searchParams).section} />;
}
