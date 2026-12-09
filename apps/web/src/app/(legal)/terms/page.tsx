import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage } from '../legal-page';

export const metadata: Metadata = { title: 'Terms of Service · Meduzellar' };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>By creating a Meduzellar account you agree to these terms.</p>

      <h2>The service</h2>
      <p>
        Meduzellar is in early development. Today you can create and secure an account; further
        features are not yet available. The service may change, pause or end.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>Give accurate information and keep it up to date.</li>
        <li>Keep your password and verification codes to yourself.</li>
        <li>You are responsible for what is done through your account.</li>
        <li>If you register an organization, you must be allowed to act for it.</li>
      </ul>

      <h2>Acceptable use</h2>
      <ul>
        <li>Do not break the law or infringe the rights of others.</li>
        <li>Do not impersonate a person or organization.</li>
        <li>
          Do not attack, overload or probe the service, or access it by automated means without
          permission.
        </li>
      </ul>
      <p>We may suspend or close an account that breaks these rules.</p>

      <h2>No warranty</h2>
      <p>
        The service is provided as is. As far as the law allows, we are not liable for indirect loss
        or for interruptions of a service in early development. Rights that the law gives you and
        that cannot be limited are not affected.
      </p>

      <h2>Privacy and changes</h2>
      <p>
        Our <Link href="/privacy">Privacy Policy</Link> explains how we handle personal data. If we
        change these terms in an important way, we will ask you to accept them again.
      </p>
    </LegalPage>
  );
}
