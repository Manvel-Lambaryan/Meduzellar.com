import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Provider-independent messaging ports (MA-DEC-018). No production provider is approved
 * (EV-13); the adapters below exist for development and tests only and the configuration
 * refuses them in production.
 */
export interface OutgoingMessage {
  readonly channel: 'email' | 'sms';
  readonly to: string;
  readonly subject?: string;
  readonly text: string;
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
