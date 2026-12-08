/**
 * Same-origin client for the Identity API (`/api/v1/auth`, proxied by next.config.ts).
 * The session lives only in an HttpOnly cookie set by the API; nothing is stored in
 * localStorage or readable by scripts.
 */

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
  init: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    /** Version precondition for `PATCH`. */
    ifMatch?: number;
    body?: unknown;
    /** Turnstile token for the endpoints that run the bot check. */
    botToken?: string | undefined;
  } = {},
): Promise<ApiResult<T>> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  let response: Response;
  try {
    // A bare path is an Identity route; another domain passes its full `/api/v1/...` path.
    response = await fetch(path.startsWith('/') ? path : `/api/v1/auth/${path}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(method === 'POST' || method === 'PATCH' ? { 'Content-Type': 'application/json' } : {}),
        ...(init.ifMatch !== undefined ? { 'If-Match': String(init.ifMatch) } : {}),
        ...(init.botToken ? { 'X-Turnstile-Token': init.botToken } : {}),
      },
      ...(method === 'POST' || method === 'PATCH'
        ? { body: JSON.stringify(init.body ?? {}) }
        : {}),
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

/** Server settings the forms depend on (`GET /auth/config`). */
export type IdentityConfig = {
  consentVersion: number;
  providers: string[];
  /** Public Turnstile site key; null when the API runs without a bot check. */
  turnstileSiteKey: string | null;
  /** Whether the API confirms phone numbers with an SMS code. */
  phoneVerification: boolean;
  /** Whether registration asks for a phone (owner decision 2026-12-06: required, no SMS). */
  phoneField: PhoneFieldMode;
};

export type PhoneFieldMode = 'required' | 'optional' | 'off';

let configRequest: Promise<IdentityConfig | null> | null = null;

/**
 * The current Terms of Service / Privacy Policy version and enabled providers, read once per
 * page load. A failed read is not cached, so the next call retries.
 */
export function identityConfig(): Promise<IdentityConfig | null> {
  configRequest ??= api<IdentityConfig>('config').then((result) => {
    const data = result.ok ? result.data : null;
    if (
      data &&
      Number.isInteger(data.consentVersion) &&
      data.consentVersion > 0 &&
      Array.isArray(data.providers)
    ) {
      const key = data.turnstileSiteKey;
      return {
        consentVersion: data.consentVersion,
        providers: data.providers,
        turnstileSiteKey:
          typeof key === 'string' && /^[A-Za-z0-9_-]{10,100}$/.test(key) ? key : null,
        phoneVerification: data.phoneVerification === true,
        // An older API without phoneField: optional when it texts codes, else off.
        phoneField:
          data.phoneField === 'required' ||
          data.phoneField === 'optional' ||
          data.phoneField === 'off'
            ? data.phoneField
            : data.phoneVerification === true
              ? 'optional'
              : 'off',
      };
    }
    configRequest = null;
    return null;
  });
  return configRequest;
}

/** Forget the cached settings (after the API reports CONSENT_OUTDATED). */
export function refreshIdentityConfig(): void {
  configRequest = null;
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
  PHONE_NOT_SUPPORTED:
    'Use a mobile number from a supported country. We can’t text a code to this one.',
  PHONE_UNAVAILABLE: 'This number can’t be used. Try another number.',
  PASSWORD_TOO_SHORT: 'Use at least 12 characters.',
  PASSWORD_TOO_LONG: 'This password is too long.',
  PASSWORD_BREACHED: 'This password appeared in a data breach. Choose a different one.',
  CONSENT_OUTDATED: 'The Terms of Service changed. Reload the page and accept them again.',
  CODE_EXPIRED: 'Request a new code.',
  EMAIL_NOT_VERIFIED: 'Verify your email first.',
  ACCOUNT_UNAVAILABLE: 'This account can’t be used right now. Contact support for help.',
  NAME_INVALID: 'Use up to 100 characters.',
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
