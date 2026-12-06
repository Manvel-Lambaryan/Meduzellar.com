import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Provider-independent messaging ports (MA-DEC-018). Email goes through Resend (owner
 * decision MA-DEC-019, free tier); no SMS provider is approved (EV-13). The file and memory
 * adapters exist for development and tests only and the configuration refuses them in
 * production.
 */
export interface OutgoingMessage {
  readonly channel: 'email' | 'sms';
  readonly to: string;
  readonly subject?: string;
  readonly text: string;
  /** Optional HTML alternative to `text` (email only). */
  /** Branded HTML version of an email (`composeEmail`); `text` stays the plain twin. */
  readonly html?: string;
  readonly purpose: string;
}

export interface MessageSender {
  send(message: OutgoingMessage): Promise<void>;
}

/**
 * Writes each message as a private JSON file under a git-ignored directory, so a developer
 * can read codes locally. Nothing is written to application logs.
 */
export class FileMailbox implements MessageSender {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = resolve(directory);
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
  }

  async send(message: OutgoingMessage): Promise<void> {
    const { html, ...record } = message;
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${message.channel}-${randomUUID()}`;
    writeFileSync(
      join(this.directory, `${name}.json`),
      JSON.stringify({ ...record, sentAt: new Date() }, null, 2),
      { mode: 0o600, flag: 'wx' },
    );
    // The HTML version beside it, to open in a browser and see the email as it is sent.
    if (html)
      writeFileSync(join(this.directory, `${name}.html`), html, { mode: 0o600, flag: 'wx' });
  }
}

/**
 * Development only: keeps a local copy of every message, then hands it to a real provider.
 * A provider refusal (for example Resend's test sender, which delivers only to the account
 * owner) is reported to `onRefused` and does not fail the request, because the copy exists.
 */
export class LocalCopySender implements MessageSender {
  constructor(
    private readonly provider: MessageSender,
    private readonly copy: MessageSender,
    private readonly onRefused: (message: OutgoingMessage, error: unknown) => void,
  ) {}

  async send(message: OutgoingMessage): Promise<void> {
    await this.copy.send(message);
    try {
      await this.provider.send(message);
    } catch (error) {
      this.onRefused(message, error);
    }
  }
}

/** In-memory capture for tests. */
export class MemoryMailbox implements MessageSender {
  readonly messages: OutgoingMessage[] = [];

  async send(message: OutgoingMessage): Promise<void> {
    this.messages.push(message);
  }

  last(to: string, purpose?: string): OutgoingMessage | undefined {
    return [...this.messages]
      .reverse()
      .find((m) => m.to === to && (!purpose || m.purpose === purpose));
  }
}

/** A provider refused or did not answer; carries no address, code or provider response. */
export class MessageDeliveryError extends Error {
  constructor(readonly retryable: boolean) {
    super('Message delivery failed');
  }
}

export interface ResendSettings {
  /** Resend API key (secret, from the environment only). */
  readonly apiKey: string;
  /** Verified sender, e.g. `Meduzellar <no-reply@mail.example.com>`. */
  readonly from: string;
}

/**
 * Sends email through the Resend HTTPS API (https://resend.com/docs/api-reference/emails).
 * Plain `fetch`, so no SDK dependency. The provider's response body is never read into
 * errors or logs: it can echo the recipient.
 */
export class ResendEmailSender implements MessageSender {
  constructor(
    private readonly settings: ResendSettings,
    private readonly request: typeof fetch = fetch,
  ) {}

  async send(message: OutgoingMessage): Promise<void> {
    if (message.channel !== 'email') throw new MessageDeliveryError(false);
    let response: Response;
    try {
      response = await this.request('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.settings.apiKey}`,
          'Content-Type': 'application/json',
          // A retried request never sends a second email.
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify({
          from: this.settings.from,
          to: [message.to],
          subject: message.subject ?? 'Meduzellar',
          text: message.text,
          ...(message.html ? { html: message.html } : {}),
          tags: [{ name: 'purpose', value: message.purpose.toLowerCase() }],
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      throw new MessageDeliveryError(true);
    }
    // Drain the body without keeping it.
    await response.arrayBuffer().catch(() => undefined);
    if (!response.ok) {
      throw new MessageDeliveryError(response.status === 429 || response.status >= 500);
    }
  }
}
