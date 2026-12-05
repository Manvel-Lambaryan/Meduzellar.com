import type { Metadata } from 'next';
import { CompleteAccount } from '../../complete-account';

export const metadata: Metadata = {
  title: 'Complete your account · Meduzellar',
  description: 'Verify your email and phone to finish setting up your Meduzellar account',
};

/** DSG-28: brings a PENDING account to ACTIVE (MA-DEC-016/017/018). */
export default function CompleteAccountPage() {
  return <CompleteAccount />;
}
