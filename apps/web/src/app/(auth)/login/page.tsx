import type { Metadata } from 'next';
import { SignInForm } from '../sign-in-form';

export const metadata: Metadata = {
  title: 'Sign in · Meduzellar',
  description: 'Continue to your Meduzellar account',
};

export default function LoginPage() {
  return <SignInForm />;
}
