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
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${message.channel}-${randomUUID()}.json`;
    writeFileSync(
      join(this.directory, name),
      JSON.stringify({ ...message, sentAt: new Date() }, null, 2),
      {
        mode: 0o600,
        flag: 'wx',
      },
    );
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
