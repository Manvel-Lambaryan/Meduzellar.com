import { createTransport, type Transporter } from 'nodemailer';
import type { MessageSender, OutgoingMessage } from './messaging.js';

export interface SmtpSettings {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly from: string;
}

/** Thrown when the SMTP server refuses or cannot take a message. Carries no address or text. */
export class SmtpError extends Error {
  constructor(readonly reason: string) {
    super(`SMTP refused the message: ${reason}`);
  }
}

type Send = (mail: {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}) => Promise<unknown>;

/**
 * Email over authenticated SMTP, for example Gmail with an app password (owner direction
 * 2026-12-05). TLS is required on both ports: 465 from the first byte, 587 through STARTTLS,
 * and the server certificate is verified. A small pool reuses the login between messages.
 */
export class SmtpEmail implements MessageSender {
  private readonly deliver: Send;
  private readonly from: string;

  constructor(settings: SmtpSettings, deliver?: Send) {
    this.from = settings.from;
    if (deliver) {
      this.deliver = deliver;
      return;
    }
    const transport: Transporter = createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: true,
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      auth: { user: settings.user, pass: settings.password },
      pool: true,
      maxConnections: 2,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      logger: false,
      debug: false,
    });
    this.deliver = (mail) => transport.sendMail(mail);
  }

  async send(message: OutgoingMessage): Promise<void> {
    if (message.channel !== 'email') throw new SmtpError('not an email');
    try {
      await this.deliver({
        from: this.from,
        to: message.to,
        subject: message.subject ?? 'Meduzellar',
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
    } catch (error) {
      // Keep only the error code and SMTP reply code; server messages can quote the recipient.
      const { code, responseCode } = (error ?? {}) as { code?: unknown; responseCode?: unknown };
      const parts = [
        typeof code === 'string' && /^[A-Z_]{2,30}$/.test(code) ? code : '',
        typeof responseCode === 'number' ? String(responseCode) : '',
      ].filter(Boolean);
      throw new SmtpError(parts.join(' ') || 'failed');
    }
  }
}
