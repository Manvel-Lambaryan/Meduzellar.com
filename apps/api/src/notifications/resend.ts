import { randomUUID } from 'node:crypto';
import type { MessageSender, OutgoingMessage } from './messaging.js';

export interface ResendSettings {
  readonly apiKey: string;
  /** `Name <address>` or a bare address on a domain verified in Resend. */
  readonly from: string;
}

/** Thrown when Resend refuses or cannot take a message. Carries no address, text or key. */
export class ResendError extends Error {
  constructor(readonly reason: string) {
    super(`Resend refused the message: ${reason}`);
  }
}

const endpoint = 'https://api.resend.com/emails';

/**
 * Email through Resend's HTTP API (development direction, owner 2026-12-05; no production
 * provider is approved, G-5). Plain text only; each send carries an idempotency key so a
 * retried request cannot deliver the same code twice.
 */
export class ResendEmail implements MessageSender {
  constructor(
    private readonly settings: ResendSettings,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async send(message: OutgoingMessage): Promise<void> {
    if (message.channel !== 'email') throw new ResendError('not an email');
    let response: Response;
    try {
      response = await this.fetcher(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.settings.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify({
          from: this.settings.from,
          to: [message.to],
          subject: message.subject ?? 'Meduzellar',
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new ResendError('unreachable');
    }
    if (response.ok) return;
    // Resend's error `name` is a fixed code (e.g. validation_error); its `message` can quote
    // the recipient, so it is never kept.
    const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
    const name =
      typeof body?.name === 'string' && /^[a-z_]{1,60}$/.test(body.name) ? body.name : '';
    throw new ResendError(`${response.status}${name ? ' ' + name : ''}`);
  }
}
