/**
 * Sharing a Feed post into private conversations. Composes two public contracts and owns no
 * data: Feed says whether the sender may pass the post on, Messenger whether each person may
 * be written to, both asked at the moment of each send. A message holds only the post's id.
 */
import { createHash } from 'node:crypto';
import type { Actor } from '../identity/actor.js';
import type { Principal } from '../identity/access.js';
import { MessengerError, type MessengerService } from '../messenger/public.js';

/** As many as one message can be forwarded to. */
export const maxShareRecipients = 10;

export type ShareResult =
  | { accountId: string; status: 'sent'; conversationId: string }
  | { accountId: string; status: 'failed'; reason: ShareFailure };

/**
 * `unavailable` covers every reason a person cannot be written to (blocked either way,
 * restricted, closed to new chats, inactive, unknown), so none of them can be told apart.
 */
export type ShareFailure = 'post_unavailable' | 'unavailable' | 'rate_limited' | 'retry';

export type ShareRequest = {
  shareId: string;
  postId: string;
  recipients: readonly string[];
  text: string;
};

type Ports = {
  feed: { shareable(actor: Actor, postId: string): Promise<boolean> };
  messenger: Pick<MessengerService, 'sharePost'>;
  limits: { consume(name: 'networkShare', subject: string): Promise<void> };
  unexpected?: (error: unknown) => void;
};

/**
 * The message id of one share to one person. A retry of the same share finds what was already
 * stored, however many tabs or attempts there were; another sender cannot collide with it.
 */
export function shareMessageId(sender: string, shareId: string, recipient: string): string {
  const bytes = createHash('sha256').update(`share:${sender}:${shareId}:${recipient}`).digest();
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export class ShareService {
  constructor(private readonly ports: Ports) {}

  async share(
    principal: Principal,
    actor: Actor,
    request: ShareRequest,
  ): Promise<{ results: ShareResult[] }> {
    const recipients = [...new Set(request.recipients)];
    if (
      !recipients.length ||
      recipients.length > maxShareRecipients ||
      recipients.includes(principal.accountId)
    )
      throw new MessengerError('VALIDATION_FAILED');
    await this.ports.limits.consume('networkShare', principal.accountId);
    const results: ShareResult[] = [];
    // One at a time: each person is judged and written on their own, and one refusal does
    // not take back what others already received.
    for (const accountId of recipients)
      results.push(await this.one(principal, actor, request, accountId));
    return { results };
  }

  private async one(
    principal: Principal,
    actor: Actor,
    request: ShareRequest,
    accountId: string,
  ): Promise<ShareResult> {
    const failed = (reason: ShareFailure): ShareResult => ({
      accountId,
      status: 'failed',
      reason,
    });
    try {
      if (!(await this.ports.feed.shareable(actor, request.postId)))
        return failed('post_unavailable');
      const { conversationId } = await this.ports.messenger.sharePost(principal, accountId, {
        clientMessageId: shareMessageId(principal.accountId, request.shareId, accountId),
        postId: request.postId,
        text: request.text,
      });
      return { accountId, status: 'sent', conversationId };
    } catch (error) {
      if (error instanceof MessengerError) {
        if (error.code === 'RATE_LIMITED') return failed('rate_limited');
        if (error.code === 'DEPENDENCY_UNAVAILABLE') return failed('retry');
        return failed('unavailable');
      }
      this.ports.unexpected?.(error);
      return failed('retry');
    }
  }
}
