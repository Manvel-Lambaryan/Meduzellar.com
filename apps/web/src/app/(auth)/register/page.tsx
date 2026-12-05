import type { Metadata } from 'next';
import { RegisterForm } from '../register-form';

export const metadata: Metadata = {
  title: 'Create Account · Meduzellar',
  description: 'Join Meduzellar and start your journey',
};

export default function RegisterPage() {
  return <RegisterForm />;
}
