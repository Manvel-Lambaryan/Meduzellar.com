/**
 * Gemini's failures in the assistant's terms. The service's own text can name the project and
 * its quotas, so only its status codes and error names reach the log, and nothing reaches the
 * client.
 */
import { AiError } from './errors.js';

type GoogleError = { status?: unknown; message?: unknown; details?: unknown };

const errorName = /^[A-Z][A-Z0-9_]{2,60}$/;

/** `ApiError.message` carries the response body as JSON, sometimes after a prefix. */
function googleError(message: string): GoogleError {
  const start = message.indexOf('{');
  if (start < 0) return {};
  try {
    return (JSON.parse(message.slice(start)) as { error?: GoogleError }).error ?? {};
  } catch {
    return {};
  }
}

const field = (value: unknown, name: string): unknown =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[name] : undefined;

/** `google.rpc.RetryInfo.retryDelay`, such as `37s`. */
function retryDelay(details: unknown[]): number | undefined {
  for (const detail of details) {
    const match = /^(\d{1,6}(?:\.\d+)?)s$/.exec(String(field(detail, 'retryDelay') ?? ''));
    if (match) return Math.max(1, Math.ceil(Number(match[1])));
  }
  return undefined;
}

export function geminiError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  const name = field(error, 'name');
  const status = field(error, 'status');
  if (name !== 'ApiError' || typeof status !== 'number') {
    return name === 'AbortError' || name === 'TimeoutError'
      ? new AiError('AI_TIMEOUT', undefined, 'aborted')
      : new AiError('AI_UNAVAILABLE', undefined, 'network');
  }
  const body = googleError(String(field(error, 'message') ?? ''));
  const details = Array.isArray(body.details) ? (body.details as unknown[]) : [];
  const text = typeof body.message === 'string' ? body.message : '';
  const names = [body.status, ...details.map((detail) => field(detail, 'reason'))].filter(
    (value): value is string => typeof value === 'string' && errorName.test(value),
  );
  const reason = [status, ...names].join(' ');
  const fail = (code: ConstructorParameters<typeof AiError>[0], retryAfter?: number) =>
    new AiError(code, retryAfter, reason);

  if (status === 429) {
    const quotas = details
      .flatMap((detail) => {
        const violations = field(detail, 'violations');
        return Array.isArray(violations) ? (violations as unknown[]) : [];
      })
      .map((violation) => String(field(violation, 'quotaId') ?? ''))
      .join(' ');
    return /PerDay/i.test(quotas) || /per day|daily|quota_exceeded/i.test(text)
      ? fail('AI_QUOTA_EXHAUSTED')
      : fail('AI_PROVIDER_BUSY', retryDelay(details) ?? 60);
  }
  if (
    status === 401 ||
    status === 403 ||
    names.includes('API_KEY_INVALID') ||
    /API key not valid/i.test(text)
  ) {
    return fail('AI_KEY_REJECTED');
  }
  if (status === 404) return fail('AI_MODEL_UNAVAILABLE');
  if (status === 400 && /location is not supported/i.test(text)) {
    return fail('AI_REGION_UNSUPPORTED');
  }
  if (status === 408 || status === 504) return fail('AI_TIMEOUT');
  if (status >= 500) return fail('AI_UNAVAILABLE');
  return fail('AI_REQUEST_REJECTED');
}
