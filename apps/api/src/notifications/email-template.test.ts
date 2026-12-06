import { identityEmails } from '../identity/emails';
import { composeEmail } from './email-template';

const base = {
  preview: 'Preview',
  heading: 'Heading',
  paragraphs: ['First paragraph.'],
  footer: 'Footer.',
};

describe('Branded email template', () => {
  it('renders the code large in HTML and plainly in the text twin', () => {
    const email = composeEmail({ ...base, code: '123456', note: 'Expires soon.' });
    expect(email.html).toContain('>123456</span>');
    expect(email.html).toMatch(/^<!DOCTYPE html>/);
    expect(email.text).toContain('Your code: 123456');
    expect(email.text).toContain('Expires soon.');
  });

  it('escapes every piece of text it is given', () => {
    const email = composeEmail({
      ...base,
      heading: '<script>alert(1)</script>',
      paragraphs: ['a & "b" \'c\''],
      action: { label: 'Go <now>', url: 'https://meduzellar.com/login?a=1&b=2' },
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('a &amp; &quot;b&quot; &#39;c&#39;');
    expect(email.html).toContain('href="https://meduzellar.com/login?a=1&amp;b=2"');
    expect(email.html).toContain('Go &lt;now&gt;');
  });

  it('refuses a malformed code and a non-web link', () => {
    expect(() => composeEmail({ ...base, code: '12345<' })).toThrow('Invalid code');
    expect(() =>
      composeEmail({ ...base, action: { label: 'x', url: 'javascript:alert(1)' } }),
    ).toThrow('Invalid URL');
  });

  it('loads nothing from outside the email', () => {
    const { html } = composeEmail({ ...base, code: '123456' });
    expect(html).not.toMatch(/<img|<link|<script|url\(/i);
  });
});

describe('Identity emails', () => {
  const origin = 'http://localhost:3000';
  const all = {
    verification: identityEmails.verification('123456', true),
    resend: identityEmails.verification('123456', false),
    recovery: identityEmails.recovery('123456'),
    linkProof: identityEmails.linkProof('123456', 'GitHub'),
    duplicate: identityEmails.duplicateRegistration(origin),
    passwordChanged: identityEmails.passwordChanged(origin),
    providerLinked: identityEmails.providerLinked(origin, 'GitHub'),
  };

  it('gives each email a subject, a text twin and HTML', () => {
    for (const email of Object.values(all)) {
      expect(email.subject.length).toBeGreaterThan(10);
      expect(email.text.length).toBeGreaterThan(20);
      expect(email.html).toContain('Meduzellar');
    }
  });

  it('puts codes only in the emails that exist to carry one', () => {
    for (const email of [all.verification, all.resend, all.recovery, all.linkProof]) {
      expect(email.text).toMatch(/\b123456\b/);
    }
    for (const email of [all.duplicate, all.passwordChanged, all.providerLinked]) {
      expect(email.text).not.toMatch(/\d{6}/);
      // Six digits that are not a #RRGGBB color.
      expect(email.html).not.toMatch(/(?<!#)\b\d{6}\b/);
    }
  });

  it('links only to pages on the public origin', () => {
    expect(all.duplicate.html).toContain(`href="${origin}/login"`);
    expect(all.passwordChanged.html).toContain(`href="${origin}/account/recovery"`);
  });
});
