import type { Metadata } from 'next';
import { ConnectAccount } from '../../connect';

export const metadata: Metadata = { title: 'Connect GitHub · Meduzellar' };

export default function Page() {
  return <ConnectAccount service="github" />;
}
