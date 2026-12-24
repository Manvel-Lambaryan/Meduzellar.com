import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { companyById } from '../../../../../demo/companies';
import { CompanyPage } from '../../company';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const company = companyById((await params).id);
  return { title: `${company?.name ?? 'Company'} · Meduzellar` };
}

export default async function Page({ params }: Props) {
  const company = companyById((await params).id);
  if (!company) notFound();
  return <CompanyPage company={company} />;
}
