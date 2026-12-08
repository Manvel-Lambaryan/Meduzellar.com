import { Logger } from '@nestjs/common';
import type { OutgoingMessage } from '../notifications/messaging';
import { SmtpError } from '../notifications/smtp';
import { deliver } from './delivery';

const message: OutgoingMessage = {
  channel: 'email',
  to: 'person@example.com',
  subject: 'Your code',
  text: 'Your code: 123456',
  purpose: 'EMAIL_VERIFY',
};

describe('deliver', () => {
  it('logs the provider error code, never the address or the provider text', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failing = (error: unknown) => ({ send: async () => Promise.reject(error) });

    expect(await deliver(failing(new SmtpError('EAUTH 535')), message)).toBe(false);
    expect(await deliver(failing(new Error('550 person@example.com unknown')), message)).toBe(
      false,
    );
    expect(await deliver(failing({ reason: 'person@example.com said no' }), message)).toBe(false);

    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines).toEqual([
      'Delivery failed: email EMAIL_VERIFY (EAUTH 535)',
      'Delivery failed: email EMAIL_VERIFY',
      'Delivery failed: email EMAIL_VERIFY',
    ]);
    warn.mockRestore();
  });
});
