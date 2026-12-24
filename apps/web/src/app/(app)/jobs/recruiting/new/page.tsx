import type { Metadata } from 'next';
import { JobFormPage } from '../../job-form';

export const metadata: Metadata = { title: 'Create job · Meduzellar' };

type Props = { searchParams: Promise<{ role?: string }> };

export default async function Page({ searchParams }: Props) {
  const { role } = await searchParams;
  return <JobFormPage key={role ?? 'new'} roleId={typeof role === 'string' ? role : null} />;
}
