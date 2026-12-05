import type { MessageSender, OutgoingMessage } from './messaging.js';

export interface TwilioSettings {
  readonly accountSid: string;
  readonly authToken: string;
  readonly sender: { readonly from: string } | { readonly messagingServiceSid: string };
}

/** Thrown when Twilio refuses or cannot take a message. Carries no phone number or text. */
export class TwilioError extends Error {
  constructor(readonly reason: string) {
    super(`Twilio refused the message: ${reason}`);
  }
}

/**
 * SMS through Twilio's Programmable Messaging REST API (owner direction 2026-12-05, G-5).
 * One request per message, with a 10 s timeout. Codes are generated and checked by Identity;
 * Twilio only carries the text.
 */
export class TwilioSms implements MessageSender {
  constructor(
    private readonly settings: TwilioSettings,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async send(message: OutgoingMessage): Promise<void> {
    if (message.channel !== 'sms') throw new TwilioError('not an SMS');
    const { accountSid, authToken, sender } = this.settings;
    const body = new URLSearchParams({ To: message.to, Body: message.text });
    if ('from' in sender) body.set('From', sender.from);
    else body.set('MessagingServiceSid', sender.messagingServiceSid);
    let response: Response;
    try {
      response = await this.fetcher(
        `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body,
          signal: AbortSignal.timeout(10000),
        },
      );
    } catch {
      throw new TwilioError('unreachable');
    }
    if (response.ok) return;
    // Twilio's numeric `code` identifies the problem (e.g. 21408 region not enabled); its
    // `message` can quote the phone number, so it is never kept.
    const json = (await response.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof json?.code === 'number' && Number.isInteger(json.code) ? json.code : 0;
    throw new TwilioError(`${response.status}${code ? ' ' + code : ''}`);
  }
}
