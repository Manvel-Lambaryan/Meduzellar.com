import type { Metadata } from 'next';
import { SchedulePage } from '../../schedule';

export const metadata: Metadata = { title: 'Schedule interview · Meduzellar' };

type Props = { searchParams: Promise<{ role?: string; candidate?: string }> };

export default async function Page({ searchParams }: Props) {
  const { role, candidate } = await searchParams;
  return (
    <SchedulePage
      roleId={typeof role === 'string' ? role : 'product-designer'}
      personId={typeof candidate === 'string' ? candidate : 'ani-melkonyan'}
    />
  );
}
