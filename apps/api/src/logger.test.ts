import { Writable } from 'node:stream';
import { createLogger } from './logger.js';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { logger: createLogger(stream), lines };
}

describe('SafeLogger redaction (RA-09)', () => {
  it('redacts sensitive fields at the top level and nested', () => {
    const { logger, lines } = capture();
    logger.info({
      password: 'hunter2hunter2',
      body: {
        code: '123456',
        email: 'a@example.com',
        phone: '+37491000000',
        newPassword: 'x'.repeat(12),
      },
      req: {
        headers: { cookie: 'mz_session=abc', authorization: 'Bearer t' },
        body: { challenge: '654321' },
      },
    });
    const output = lines.join('');
    for (const secret of [
      'hunter2hunter2',
      '123456',
      'a@example.com',
      '+37491000000',
      'mz_session=abc',
      'Bearer t',
      '654321',
      'x'.repeat(12),
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain('[REDACTED]');
  });

  it('keeps non-sensitive fields', () => {
    const { logger, lines } = capture();
    logger.info({ context: 'Identity', body: { state: 'PENDING' } });
    expect(lines.join('')).toContain('PENDING');
  });
});
