import { z } from 'zod';

export const messageMaxLength = 4000;
const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

/** Text people type: NFC, no control characters except line breaks and tabs. */
const messageText = z
  .string()
  .transform((value) => value.normalize('NFC'))
  .refine((value) => value.trim().length > 0, 'EMPTY')
  .refine((value) => value.length <= messageMaxLength, 'TOO_LONG')
  // eslint-disable-next-line no-control-regex
  .refine((value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), 'CONTROL');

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
    })
    .strict(),
  createConversation: z.object({ peerAccountId: uuid }).strict(),
  send: z.object({ clientMessageId: uuid, text: messageText }).strict(),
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
  edit: z
    .object({ text: messageText, expectedRevision: z.number().int().min(1).max(100000) })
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
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .strict()
    .refine((value) => value.before === undefined || value.after === undefined),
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
