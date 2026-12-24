import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { people, personById } from '../../../../../demo/people';
import { ProfilePage } from '../../profile';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const person = personById((await params).id);
  return { title: `${person?.name ?? 'Profile'} · Meduzellar` };
}

export default async function Page({ params }: Props) {
  const person = personById((await params).id);
  if (!person) notFound();
  if (person.id === people.mira.id) redirect('/network/me');
  return <ProfilePage person={person} />;
}
