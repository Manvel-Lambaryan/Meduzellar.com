import { z } from 'zod';
import { type MediaKind, mediaLimits } from './media-types.js';

export const messageMaxLength = 4000;
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** Text people type: NFC, no control characters except line breaks and tabs. */
export const messageText = z
  .string()
  .transform((value) => value.normalize('NFC'))
  .refine((value) => value.trim().length > 0, 'EMPTY')
  .refine((value) => value.length <= messageMaxLength, 'TOO_LONG')
  // eslint-disable-next-line no-control-regex
  .refine((value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), 'CONTROL');

/** One emoji as people see it (with skin tone, flag or joiner sequences), nothing else. */
const oneEmoji = new RegExp('^\\p{RGI_Emoji}$', 'v');
const emoji = z
  .string()
  .max(40)
  .refine((value) => oneEmoji.test(value), 'NOT_AN_EMOJI');

/** Unsent text: like a message, but it may be empty or only spaces. */
const draftText = z
  .string()
  .transform((value) => value.normalize('NFC'))
  .refine((value) => value.length <= messageMaxLength, 'TOO_LONG')
  // eslint-disable-next-line no-control-regex
  .refine((value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), 'CONTROL');

const unique = (values: readonly string[]) => new Set(values).size === values.length;

/** Bulk limits: what one request may touch (MA-DEC-037). */
export const bulkLimits = { forwardMessages: 20, forwardConversations: 5, deleteMessages: 100 };

export const usernamePattern = /^[a-z][a-z0-9_]{2,31}$/;

export const schemas = {
  uuid,
  profile: z
    .object({
      username: z
        .string()
        .trim()
        .transform((value) => value.replace(/^@/, '').toLowerCase())
        .pipe(z.string().regex(usernamePattern)),
      displayName: z
        .string()
        .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
        .pipe(z.string().min(1).max(64))
        // eslint-disable-next-line no-control-regex
        .refine((value) => !/[\u0000-\u001F\u007F]/.test(value)),
      discoverable: z.boolean().default(true),
      showLastSeen: z.boolean().default(true),
    })
    .strict(),
  /**
   * People search from one character (MA-DEC-027). `q` is matched case-insensitively against
   * usernames and display names; a leading "@" is ignored. The cursor is opaque
   * ("<rank>:<username>") and only issued for queries of three characters or more.
   */
  search: z
    .object({
      q: z
        .string()
        .transform((value) =>
          value.normalize('NFC').trim().replace(/^@/, '').replace(/\s+/g, ' ').toLowerCase(),
        )
        .pipe(
          z
            .string()
            .min(1)
            .max(64)
            // eslint-disable-next-line no-control-regex
            .regex(/^[^\u0000-\u001F\u007F]+$/),
        ),
      cursor: z
        .string()
        .regex(/^[0-4]:[a-z][a-z0-9_]{2,31}$/)
        .optional(),
      /** `share`: only people a message could be sent to now. */
      for: z.literal('share').optional(),
    })
    .strict(),
  createConversation: z.object({ peerAccountId: uuid }).strict(),
  send: z
    .object({ clientMessageId: uuid, text: messageText, replyToMessageId: uuid.optional() })
    .strict(),
  /** Voice upload metadata (MA-DEC-035); the audio itself is the raw request body. */
  voice: z
    .object({
      clientMessageId: uuid,
      durationMs: z.coerce.number().int().min(300).max(300_000),
      // Up to 64 levels, one byte each, base64url without padding.
      waveform: z
        .string()
        .regex(/^[A-Za-z0-9_-]{0,86}$/)
        .default(''),
    })
    .strict(),
  // Media and files (MA-DEC-038).
  upload: z
    .object({
      clientUploadId: uuid,
      kind: z
        .enum(['image', 'video', 'audio', 'file'])
        .transform((value) => value.toUpperCase() as MediaKind),
      name: z.string().min(1).max(255),
      size: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
      // What the sender's browser measured; used only when the file does not say.
      durationMs: z.number().int().min(1).max(mediaLimits.mediaDurationMs).optional(),
      width: z.number().int().min(1).max(mediaLimits.videoSide).optional(),
      height: z.number().int().min(1).max(mediaLimits.videoSide).optional(),
    })
    .strict(),
  uploadPart: z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict(),
  partNumber: z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number),
  media: z
    .object({
      clientMessageId: uuid,
      uploadIds: z.array(uuid).min(1).max(mediaLimits.attachmentsPerMessage).refine(unique),
      caption: draftText.transform((value) => value.trim()).default(''),
      replyToMessageId: uuid.optional(),
    })
    .strict(),
  gallery: z
    .object({
      type: z.enum(['photos', 'videos', 'files', 'audio', 'voice']),
      cursor: z
        .string()
        .regex(/^\d{1,15}\.\d$/)
        .optional(),
      q: z
        .string()
        .transform((value) => value.normalize('NFC').trim())
        .pipe(z.string().min(1).max(100))
        .optional(),
    })
    .strict(),
  mediaVariant: z.enum(['content', 'thumbnail']),
  mediaQuery: z.object({ download: z.literal('1').optional() }).strict(),
  edit: z
    // Empty removes a caption; the service refuses it for a text message.
    .object({
      text: z.union([messageText, z.literal('')]),
      expectedRevision: z.number().int().min(1).max(100000),
    })
    .strict(),
  receipts: z
    .object({
      delivered: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
      read: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    })
    .strict()
    .refine((value) => value.delivered !== undefined || value.read !== undefined),
  history: z
    .object({
      before: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
      after: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
      around: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .strict()
    .refine(
      (value) =>
        [value.before, value.after, value.around].filter((item) => item !== undefined).length <= 1,
    ),
  // Private messaging completion (MA-DEC-037).
  changes: z
    .object({
      cursor: z
        .string()
        .regex(/^\d{1,15}\.\d{1,15}(?:\.\d{1,15}\.[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?$/),
    })
    .strict(),
  reaction: z.object({ emoji }).strict(),
  forward: z
    .object({
      messages: z
        .array(z.object({ messageId: uuid, clientMessageId: uuid }).strict())
        .min(1)
        .max(bulkLimits.forwardMessages)
        .refine((items) => unique(items.map((item) => item.messageId)))
        .refine((items) => unique(items.map((item) => item.clientMessageId))),
      conversationIds: z.array(uuid).min(1).max(bulkLimits.forwardConversations).refine(unique),
    })
    .strict(),
  bulkDelete: z
    .object({
      messageIds: z.array(uuid).min(1).max(bulkLimits.deleteMessages).refine(unique),
      scope: z.enum(['me', 'everyone']),
    })
    .strict(),
  /** A body, not a query string: what people search for must not end up in access logs. */
  messageSearch: z
    .object({
      q: z
        .string()
        .transform((value) => value.normalize('NFC').trim().replace(/\s+/g, ' '))
        .pipe(
          z
            .string()
            .min(2)
            .max(100)
            // eslint-disable-next-line no-control-regex
            .regex(/^[^\u0000-\u001F\u007F]+$/),
        ),
      conversationId: uuid.optional(),
      cursor: uuid.optional(),
    })
    .strict(),
  conversationPreferences: z
    .object({
      mute: z.enum(['off', '8h', '1w', 'always']).optional(),
      archived: z.boolean().optional(),
      pinned: z.boolean().optional(),
      markedUnread: z.boolean().optional(),
    })
    .strict()
    .refine((value) => Object.values(value).some((item) => item !== undefined))
    .refine((value) => !(value.archived && value.pinned)),
  draft: z.object({ text: draftText, replyToMessageId: uuid.optional() }).strict(),
  settings: z
    .object({
      discoverable: z.boolean().optional(),
      showLastSeen: z.boolean().optional(),
      showOnline: z.boolean().optional(),
      showTyping: z.boolean().optional(),
      readReceipts: z.boolean().optional(),
      // MA-DEC-039: enforced when a chat is created and when a call starts.
      allowNewChats: z.enum(['EVERYONE', 'NOBODY']).optional(),
      allowCalls: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
    })
    .strict()
    .refine((value) => Object.values(value).some((item) => item !== undefined)),
  list: z.object({ cursor: z.string().max(80).optional() }).strict(),
  block: z.object({ accountId: uuid }).strict(),
  report: z
    .object({
      conversationId: uuid,
      messageId: uuid.optional(),
      reason: z.enum(['spam', 'harassment', 'other']),
    })
    .strict(),
  deleteScope: z.object({ scope: z.enum(['me', 'everyone']) }).strict(),
  typing: z.object({ conversationId: uuid }).strict(),
  // Voice calls (MA-DEC-036): every socket payload is checked before anything is relayed.
  callInvite: z.object({ conversationId: uuid }).strict(),
  callId: z.object({ callId: uuid }).strict(),
  callResume: z.object({ callId: uuid, token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict(),
  callMedia: z
    .object({ callId: uuid, state: z.enum(['connected', 'reconnecting', 'failed']) })
    .strict(),
  callSignal: z
    .object({
      callId: uuid,
      signal: z.discriminatedUnion('kind', [
        z
          .object({
            kind: z.literal('description'),
            description: z
              .object({ type: z.enum(['offer', 'answer']), sdp: z.string().min(1).max(6000) })
              .strict(),
          })
          .strict(),
        z
          .object({
            kind: z.literal('candidate'),
            candidate: z
              .object({
                candidate: z.string().max(1000),
                sdpMid: z.string().max(32).nullable().optional(),
                sdpMLineIndex: z.number().int().min(0).max(16).nullable().optional(),
                usernameFragment: z.string().max(64).nullable().optional(),
              })
              .strict()
              .nullable(),
          })
          .strict(),
      ]),
    })
    .strict(),
  empty: z.object({}).strict(),
};

/** Escapes LIKE wildcards so a search term is matched literally. */
/** `term` with LIKE wildcards made literal (the default escape character is a backslash). */
export function likeLiteral(term: string): string {
  return term.replace(/[\\%_]/g, (match) => `\\${match}`);
}

export function likePrefix(term: string): string {
  return `${likeLiteral(term)}%`;
}
