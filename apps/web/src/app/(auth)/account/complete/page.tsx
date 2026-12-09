import type { Metadata } from 'next';
import { chatPreviewEnabled } from '../../../../server/chat-preview';
import { CompleteAccount } from '../../complete-account';

export const metadata: Metadata = {
  title: 'Complete your account · Meduzellar',
  description: 'Verify your email to finish setting up your Meduzellar account',
};

/** DSG-28: brings a PENDING account to ACTIVE (MA-DEC-016/017/018). */
export default function CompleteAccountPage() {
  return <CompleteAccount chatAvailable={chatPreviewEnabled()} />;
}
