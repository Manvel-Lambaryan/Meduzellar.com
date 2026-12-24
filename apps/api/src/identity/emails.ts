import { composeEmail } from '../notifications/email-template.js';

/**
 * Every Identity email in one place: subject, plain text and branded HTML. Codes appear only
 * where the email exists to carry one; notices never contain a code.
 */
export interface EmailParts {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const expiry = 'This code expires in 15 minutes and works once.';

function build(subject: string, content: Parameters<typeof composeEmail>[0]): EmailParts {
  return { subject, ...composeEmail(content) };
}

export const identityEmails = {
  verification(code: string, newAccount: boolean): EmailParts {
    return build('Your Meduzellar verification code', {
      preview: `Your verification code is ${code}`,
      heading: 'Confirm your email',
      paragraphs: ['Enter this code in Meduzellar to confirm your email address.'],
      code,
      note: expiry,
      footer: newAccount
        ? 'You received this because this address was used to create a Meduzellar account. If that was not you, ignore this email.'
        : 'You received this because a verification code was requested for your Meduzellar account.',
    });
  },

  duplicateRegistration(origin: string): EmailParts {
    return build('Someone tried to create a Meduzellar account with your email', {
      preview: 'This email already has a Meduzellar account.',
      heading: 'You already have an account',
      paragraphs: [
        'Someone tried to create a Meduzellar account with this email address, which already has one.',
        'If it was you, sign in. If you forgot your password, choose “Forgot password?” on the sign-in page: the reset code also confirms this email.',
      ],
      action: { label: 'Sign in', url: `${origin}/login` },
      footer: 'If it was not you, you can ignore this email. Nothing changed on your account.',
    });
  },

  recovery(code: string): EmailParts {
    return build('Reset your Meduzellar password', {
      preview: `Your password reset code is ${code}`,
      heading: 'Reset your password',
      paragraphs: ['Enter this code in Meduzellar, then choose a new password.'],
      code,
      note: `${expiry} It only works in the browser where you asked for it.`,
      footer:
        'If you did not ask to reset your password, ignore this email. Your password has not changed.',
    });
  },

  passwordChanged(origin: string): EmailParts {
    return build('Your Meduzellar password was changed', {
      preview: 'Your password was changed and other devices were signed out.',
      heading: 'Your password was changed',
      paragraphs: [
        'The password for your Meduzellar account was just changed, and every other device was signed out.',
        'If this was not you, reset your password now.',
      ],
      action: { label: 'Reset password', url: `${origin}/account/recovery` },
      footer: 'You received this security notice because your account password changed.',
    });
  },

  signInAlert(origin: string, device: string, when: string): EmailParts {
    return build('New sign-in to your Meduzellar account', {
      preview: `Your account was signed in to on ${device}.`,
      heading: 'New sign-in',
      paragraphs: [
        `Your Meduzellar account was signed in to on ${device} at ${when} (UTC).`,
        'If this was you, there is nothing to do. If it was not, reset your password: that signs every device out.',
      ],
      action: { label: 'Reset password', url: `${origin}/account/recovery` },
      footer:
        'You received this because sign-in alerts are on. Turn them off in Settings › Notifications.',
    });
  },

  linkProof(code: string, provider: string): EmailParts {
    return build(`Confirm linking ${provider} to your Meduzellar account`, {
      preview: `Your code to link ${provider} is ${code}`,
      heading: `Confirm linking ${provider}`,
      paragraphs: [
        `Someone is linking a ${provider} account to your Meduzellar account. If it is you, enter this code.`,
      ],
      code,
      note: expiry,
      footer: 'If it is not you, ignore this email. Nothing changes without the code.',
    });
  },

  providerLinked(origin: string, provider: string): EmailParts {
    return build(`${provider} was linked to your Meduzellar account`, {
      preview: `A ${provider} account was linked to your Meduzellar account.`,
      heading: `${provider} was linked`,
      paragraphs: [
        `A ${provider} account was just linked to your Meduzellar account. You can now sign in with ${provider}.`,
        'If this was not you, reset your password and contact support.',
      ],
      action: { label: 'Reset password', url: `${origin}/account/recovery` },
      footer:
        'You received this security notice because a sign-in method was added to your account.',
    });
  },
};
