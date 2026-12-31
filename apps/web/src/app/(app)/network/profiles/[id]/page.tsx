import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { people, personById } from '../../../../../demo/people';
import { isAccountId } from '../../_people/api';
import { RealProfile } from '../../_people/real-profile';
import { ProfilePage } from '../../profile';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const person = personById((await params).id);
  return { title: `${person?.name ?? 'Profile'} · Meduzellar` };
}

/**
 * A UUID is a real account: the API decides what this viewer may see. Any other id is a
 * sample profile, or does not exist.
 */
export default async function Page({ params }: Props) {
  const { id } = await params;
  if (isAccountId(id)) return <RealProfile id={id.toLowerCase()} />;
  const person = personById(id);
  if (!person) notFound();
  if (person.id === people.mira.id) redirect('/network/me');
  return <ProfilePage person={person} />;
}
