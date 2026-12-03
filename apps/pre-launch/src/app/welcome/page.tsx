import type { Metadata } from 'next';
import { WelcomeExperience } from './welcome-experience';
import './welcome-theme.css';

export const metadata: Metadata = {
  title: 'Welcome to Meduzellar',
  icons: { icon: { url: '/brand/welcome/favicon.svg', type: 'image/svg+xml' } },
  description:
    'Explore the vision for Meduzellar, a platform built around professional collaboration.',
};

export default function WelcomePage() {
  return <WelcomeExperience />;
}
