import type { Metadata } from 'next';
import { LegalPage } from '../legal-page';

export const metadata: Metadata = { title: 'Privacy Policy · Meduzellar' };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>This page explains what Meduzellar collects, why, and who processes it for us.</p>

      <h2>What we collect</h2>
      <ul>
        <li>Account details: email address, phone number, and your name or company name.</li>
        <li>Your password, stored only as a one-way hash. We cannot read your password back.</li>
        <li>
          If you sign in with Google or GitHub: your account identifier there, your email address
          and your name. We never receive your Google or GitHub password.
        </li>
        <li>
          If you fill in a professional profile: your status, specializations, skills and work
          preferences. The profile is private to you.
        </li>
        <li>
          Sign-in sessions, a short device label, your acceptance of these documents, and a security
          log in which IP addresses are stored only as hashes.
        </li>
        <li>If you join the early-access list: your email address and the time you agreed.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        To create and run your account, send verification and recovery codes, keep accounts secure,
        stop automated abuse, and contact you about early access if you asked us to. We do not sell
        your personal data or use it for advertising.
      </p>

      <h2>Services that process data for us</h2>
      <ul>
        <li>Vercel hosts the website and the API.</li>
        <li>Neon hosts the database.</li>
        <li>Resend delivers our email.</li>
        <li>Cloudflare Turnstile checks that forms are filled in by a person.</li>
        <li>Google and GitHub, only when you choose to sign in with them.</li>
      </ul>
      <p>These services may process data outside your country.</p>

      <h2>Cookies and browser storage</h2>
      <p>
        We use cookies that are needed to sign you in and keep the sign-in secure. Your browser also
        remembers a few choices, such as the colour theme and account type. We do not use
        advertising or tracking cookies.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep account data while your account exists. Security records may be kept longer where
        needed to protect the service.
      </p>

      <h2>Your choices</h2>
      <p>
        You can ask to see, correct or delete your personal data. You can remove Meduzellar’s access
        to your Google or GitHub account in that provider’s account settings.
      </p>
    </LegalPage>
  );
}
