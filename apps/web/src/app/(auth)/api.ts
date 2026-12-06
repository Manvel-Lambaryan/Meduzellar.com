/**
 * Same-origin client for the Identity API (`/api/v1/auth`, proxied by next.config.ts).
 * The session lives only in an HttpOnly cookie set by the API; nothing is stored in
 * localStorage or readable by scripts.
 */

/** Current Terms of Service / Privacy Policy version; the API rejects a stale one. */
export const consentVersion = 1;

export type FieldProblem = { field: string; code: string };

export type ApiError = {
  code: string;
  fields?: FieldProblem[];
  attemptsLeft?: number;
  retryAfter?: number;
};

export type ApiResult<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; error: ApiError };

export type Requirement = 'email_verification' | 'phone' | 'phone_verification' | 'consent';

export type AccountStatus = {
  accountId: string;
  state: 'PENDING' | 'ACTIVE' | 'LOCKED' | 'SUSPENDED';
  requirements: Requirement[];
  /** Separate security states: an email code never verifies a phone. */
  emailVerified: boolean;
  phoneVerified: boolean;
  providers: string[];
  hasPassword: boolean;
};

export async function api<T = null>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown } = {},
): Promise<ApiResult<T>> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  let response: Response;
  try {
    response = await fetch(`/api/v1/auth/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(method === 'POST' ? { body: JSON.stringify(init.body ?? {}) } : {}),
    });
  } catch {
    return { ok: false, status: 0, error: { code: 'NETWORK' } };
  }
  const text = await response.text().catch(() => '');
  let json: unknown;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (response.ok) return { ok: true, status: response.status, data: json as T };
  const error = (json as { error?: ApiError } | null)?.error;
  return {
    ok: false,
    status: response.status,
    error:
      error && typeof error.code === 'string'
        ? error
        : { code: response.status >= 500 ? 'UNAVAILABLE' : 'UNKNOWN' },
  };
}

function minutes(seconds: number | undefined): string {
  if (!seconds || seconds < 60) return 'a minute';
  const value = Math.ceil(seconds / 60);
  return value === 1 ? '1 minute' : `${value} minutes`;
}

/** One plain-language message for errors that are not tied to a field. */
export function generalMessage(error: ApiError): string {
  switch (error.code) {
    case 'NETWORK':
    case 'UNAVAILABLE':
    case 'DEPENDENCY_UNAVAILABLE':
    case 'INTERNAL_ERROR':
      return 'We couldn’t reach Meduzellar. Check your connection and try again.';
    case 'RATE_LIMITED':
      return `Too many attempts. Try again in ${minutes(error.retryAfter)}.`;
    case 'BOT_CHECK_FAILED':
      return 'We couldn’t confirm you’re human. Reload the page and try again.';
    case 'UNAUTHENTICATED':
      return 'Your session has ended. Sign in again.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** Messages for field codes the API returns. */
export const fieldMessages: Record<string, string> = {
  EMAIL_INVALID: 'Enter a valid email address, like name@example.com.',
  PHONE_INVALID: 'Enter a valid phone number.',
  PHONE_REQUIRED: 'Enter your phone number.',
  PHONE_NOT_SUPPORTED: 'We can’t send a code to this number right now.',
  PHONE_UNAVAILABLE: 'This number can’t be used. Try another number.',
  PASSWORD_TOO_SHORT: 'Use at least 12 characters.',
  PASSWORD_TOO_LONG: 'This password is too long.',
  PASSWORD_BREACHED: 'This password appeared in a data breach. Choose a different one.',
  CONSENT_OUTDATED: 'The Terms of Service changed. Reload the page and accept them again.',
  CODE_EXPIRED: 'Request a new code.',
  EMAIL_NOT_VERIFIED: 'Verify your email first.',
};

export function codeMessage(error: ApiError): string {
  const field = error.fields?.find(
    (problem) => problem.field === 'code' || problem.field === 'challenge',
  );
  if (field?.code === 'CODE_INCORRECT' && error.attemptsLeft !== undefined) {
    return `That code is not correct. ${error.attemptsLeft} ${error.attemptsLeft === 1 ? 'attempt' : 'attempts'} left.`;
  }
  if (
    field?.code === 'CODE_EXPIRED' ||
    (error.code === 'STATE_CONFLICT' && error.attemptsLeft === 0)
  ) {
    return 'Request a new code.';
  }
  if (error.code === 'VALIDATION_FAILED') return 'Enter the 6-digit code.';
  return generalMessage(error);
}
