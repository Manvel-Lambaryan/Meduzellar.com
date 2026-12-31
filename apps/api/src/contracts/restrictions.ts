/**
 * The independent actions of the owner's Option C (2026-12-31). Types only: apart from
 * Messenger's block, its conversation mute and Feed's own post feedback, none of these has
 * runtime storage, and none of them deletes messages, relationships or data.
 */
import type { AccountId, ConversationId, SubjectRef } from './identity.js';

export type Surface = 'messaging' | 'network-visibility' | 'feed-listing' | 'notifications';

export type Restriction =
  /** Platform-wide, and effective in both directions whoever made it. */
  | { kind: 'user-block'; by: AccountId; subject: SubjectRef }
  /** Messaging only: it does not change what either person sees in Network. */
  | { kind: 'message-restriction'; by: AccountId; subject: SubjectRef }
  /** Quiet only: it changes no authorization. */
  | {
      kind: 'notification-mute';
      by: AccountId;
      target: SubjectRef | { kind: 'conversation'; conversationId: ConversationId };
    }
  /** A viewing preference: it does not block communication. */
  | { kind: 'feed-hide'; by: AccountId; target: SubjectRef | { kind: 'post'; postId: string } };

export type RestrictionKind = Restriction['kind'];

export const restrictionSurfaces: Readonly<Record<RestrictionKind, readonly Surface[]>> = {
  'user-block': ['messaging', 'network-visibility', 'feed-listing', 'notifications'],
  'message-restriction': ['messaging'],
  'notification-mute': ['notifications'],
  'feed-hide': ['feed-listing'],
};

/** A relationship, not a restriction: removing it (unfollow) blocks nobody. */
export type FollowRelationship = { follower: AccountId; followee: SubjectRef };
