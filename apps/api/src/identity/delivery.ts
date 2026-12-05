import { Logger } from '@nestjs/common';
import type { MessageSender, OutgoingMessage } from '../notifications/messaging.js';

const log = new Logger('Identity');

/**
 * Sends a message after the database work has committed. A delivery failure never turns a
 * committed outcome into an error: the person can ask for a resend, and a failure on one path
 * (an existing account) must not answer differently from another (no enumeration). Callers
 * for which a lost message is the whole point of the request check the result.
 */
export async function deliver(sender: MessageSender, message: OutgoingMessage): Promise<boolean> {
  try {
    await sender.send(message);
    return true;
  } catch (error) {
    // Purpose, channel and the provider's error code only: never the address, phone or code.
    log.warn(`Delivery failed: ${message.channel} ${message.purpose}${reasonOf(error)}`);
    return false;
  }
}

/**
 * The sanitized `reason` the SMTP, Twilio and Resend senders attach (for example
 * `EAUTH 535`), so a failure can be diagnosed from the logs. Anything else is left out.
 */
function reasonOf(error: unknown): string {
  const reason = (error as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && /^[A-Za-z0-9_ .-]{1,60}$/.test(reason) ? ` (${reason})` : '';
}
