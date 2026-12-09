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
