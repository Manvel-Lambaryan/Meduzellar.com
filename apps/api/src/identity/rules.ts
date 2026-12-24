import { parsePhoneNumberFromString } from 'libphonenumber-js/max';
import { z } from 'zod';

/** Same limits as the web form (P0 field contract). */
export const passwordMinLength = 12;
export const passwordMaxBytes = 128;

/**
 * Canonical email for uniqueness: NFC, trimmed, lower-cased. No provider-specific folding
 * (dots, plus tags), which is not reliable across domains.
 */
export function canonicalEmail(input: string): string | null {
  const value = input.normalize('NFC').trim();
  if (
    Buffer.byteLength(value, 'utf8') > 254 ||
    !/^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/u.test(value)
  ) {
    return null;
  }
  return value.toLowerCase();
}

export type PhoneResult = { e164: string; country: string; mobile: boolean };

/**
 * Validates with libphonenumber metadata (the same pinned version as the web form) and
 * returns E.164. `mobile` is false for numbers that cannot receive SMS (fixed line, premium…).
 */
export function normalizePhone(input: string, country?: string): PhoneResult | null {
  const value = input.trim();
  if (!/^\+?[\d\s().-]{4,24}$/.test(value)) return null;
  const parsed = value.startsWith('+')
    ? parsePhoneNumberFromString(value)
    : country
      ? parsePhoneNumberFromString(value, country as never)
      : undefined;
  if (!parsed?.isValid() || !parsed.country) return null;
  const type = parsed.getType();
  return {
    e164: parsed.number,
    country: parsed.country,
    mobile: type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE',
  };
}

export function passwordProblem(password: string): string | null {
  if (password.length < passwordMinLength) return 'PASSWORD_TOO_SHORT';
  if (Buffer.byteLength(password, 'utf8') > passwordMaxBytes) return 'PASSWORD_TOO_LONG';
  return null;
}

const code = z.string().regex(/^\d{6}$/);
const name = z.string().trim().min(1).max(100).optional();

/** Request bodies. `strict()` rejects unknown fields (contract: unknown field → 400). */
export const schemas = {
  register: z
    .object({
      email: z.string().max(320),
      // Optional (owner decision 2026-12-05); refused when phone numbers are off.
      phone: z.string().max(24).optional(),
      password: z.string().max(512),
      consentVersion: z.number().int().positive(),
      givenName: name,
      familyName: name,
      intent: z.enum(['USER', 'OFFICE']).optional(),
    })
    .strict(),
  code: z.object({ code }).strict(),
  optionalCode: z.object({ code: code.optional() }).strict(),
  empty: z.object({}).strict(),
  signIn: z
    .object({
      email: z.string().max(320),
      password: z.string().max(512),
    })
    .strict(),
  complete: z
    .object({
      phone: z.string().max(24).optional(),
      consentVersion: z.number().int().positive(),
      givenName: name,
      familyName: name,
      intent: z.enum(['USER', 'OFFICE']).optional(),
    })
    .strict(),
  recovery: z.object({ email: z.string().max(320) }).strict(),
  recoveryComplete: z.object({ challenge: code, newPassword: z.string().max(512) }).strict(),
  oauthStart: z
    .object({
      returnPath: z
        .string()
        .max(200)
        .regex(/^\/[A-Za-z0-9/_-]*$/),
      intent: z.enum(['USER', 'OFFICE']).optional(),
    })
    .strict(),
};

/** IANA zones this runtime knows; anything else is refused. */
const timeZones = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);

/** MA-DEC-039: only the fields sent change. English is the only interface language today. */
export const preferencesPatch = z
  .object({
    language: z.enum(['en']).optional(),
    region: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .optional(),
    timeZone: z
      .string()
      .max(64)
      .refine((zone) => timeZones.has(zone))
      .nullable()
      .optional(),
    dateFormat: z.enum(['AUTO', 'DMY', 'MDY', 'YMD']).optional(),
    timeFormat: z.enum(['AUTO', 'H24', 'H12']).optional(),
    signInAlerts: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined));

export const passwordChange = z
  .object({ currentPassword: z.string().min(1).max(512), newPassword: z.string().max(512) })
  .strict();

export const intentSchema = z.object({ intent: z.enum(['USER', 'OFFICE']) }).strict();

/** Paths the web app may return to after authentication (no open redirect). */
export const returnPaths = new Set([
  '/account/complete',
  '/workspace/choose',
  '/login',
  '/register',
]);
