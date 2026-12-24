import { geminiError } from './gemini-errors';

/** What the SDK throws: `ApiError` with the response body as its message. */
const apiError = (status: number, error: Record<string, unknown>, prefix = '') =>
  Object.assign(new Error(prefix + JSON.stringify({ error: { code: status, ...error } })), {
    name: 'ApiError',
    status,
  });

const quota = (quotaId: string) => ({ violations: [{ quotaId }] });

describe('Gemini failures (MA-DEC-043)', () => {
  test('daily and per-minute quotas are told apart', () => {
    const day = geminiError(
      apiError(429, {
        status: 'RESOURCE_EXHAUSTED',
        details: [quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier')],
      }),
    );
    expect(day.code).toBe('AI_QUOTA_EXHAUSTED');
    const minute = geminiError(
      apiError(429, {
        status: 'RESOURCE_EXHAUSTED',
        details: [
          quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'),
          { retryDelay: '36.4s' },
        ],
      }),
    );
    expect(minute).toMatchObject({ code: 'AI_PROVIDER_BUSY', retryAfter: 37 });
  });

  test('key, model, region and outage answers', () => {
    const code = (status: number, error: Record<string, unknown>) =>
      geminiError(apiError(status, error)).code;
    expect(
      code(400, { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] }),
    ).toBe('AI_KEY_REJECTED');
    expect(code(403, { status: 'PERMISSION_DENIED' })).toBe('AI_KEY_REJECTED');
    expect(code(404, { status: 'NOT_FOUND' })).toBe('AI_MODEL_UNAVAILABLE');
    expect(
      code(400, {
        status: 'FAILED_PRECONDITION',
        message: 'User location is not supported for the API use.',
      }),
    ).toBe('AI_REGION_UNSUPPORTED');
    expect(code(400, { status: 'INVALID_ARGUMENT' })).toBe('AI_REQUEST_REJECTED');
    expect(code(503, { status: 'UNAVAILABLE' })).toBe('AI_UNAVAILABLE');
    expect(code(504, { status: 'DEADLINE_EXCEEDED' })).toBe('AI_TIMEOUT');
    expect(geminiError(apiError(500, {}, 'got status: INTERNAL. ')).code).toBe('AI_UNAVAILABLE');
  });

  test('the log line has codes only, never the service’s text', () => {
    const failure = geminiError(
      apiError(403, {
        status: 'PERMISSION_DENIED',
        message: 'Project 123456 key AIza-secret was reported as leaked',
        details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }, { reason: 'free text reason' }],
      }),
    );
    expect(failure.reason).toBe('403 PERMISSION_DENIED API_KEY_SERVICE_BLOCKED');
  });

  test('network failures and aborts are not provider answers', () => {
    expect(geminiError(new TypeError('fetch failed')).code).toBe('AI_UNAVAILABLE');
    expect(geminiError(new DOMException('aborted', 'AbortError')).code).toBe('AI_TIMEOUT');
    expect(geminiError(undefined).code).toBe('AI_UNAVAILABLE');
  });
});
