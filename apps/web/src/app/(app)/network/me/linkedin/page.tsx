import type { Metadata } from 'next';
import { ConnectAccount } from '../../connect';

export const metadata: Metadata = { title: 'Import from LinkedIn · Meduzellar' };

export default function Page() {
  return <ConnectAccount service="linkedin" />;
}
