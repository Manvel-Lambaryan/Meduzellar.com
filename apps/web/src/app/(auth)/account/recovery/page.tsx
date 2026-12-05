import type { Metadata } from 'next';
import { RecoveryForm } from '../../recovery-form';

export const metadata: Metadata = {
  title: 'Reset your password · Meduzellar',
  description: 'Reset your Meduzellar password with a code sent to your email',
};

/** DSG-19: password recovery by 6-digit email code (G-6). */
export default function RecoveryPage() {
  return <RecoveryForm />;
}
