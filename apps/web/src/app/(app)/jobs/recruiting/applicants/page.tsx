import type { Metadata } from 'next';
import { ApplicantsPage } from '../../applicants';

export const metadata: Metadata = { title: 'Applicants · Meduzellar' };

type Props = { searchParams: Promise<{ role?: string }> };

export default async function Page({ searchParams }: Props) {
  const { role } = await searchParams;
  return (
    <ApplicantsPage key={role} roleId={typeof role === 'string' ? role : 'product-designer'} />
  );
}
