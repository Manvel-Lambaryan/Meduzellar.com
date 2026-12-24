import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { jobById } from '../../../../demo/job-list';
import { JobPage } from '../job';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const job = jobById((await params).id);
  return { title: `${job?.title ?? 'Job'} · Meduzellar` };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  // Roles published in this preview exist only in the browser, which decides about them.
  if (!jobById(id) && !/^(design-intern|ux-writer|role-\d{1,3})$/.test(id)) notFound();
  return <JobPage id={id} />;
}
