/** Public outcomes of the assistant. Provider messages never leave the server. */
export const aiErrors = {
  AI_NOT_CONFIGURED: { status: 503, message: 'The assistant is not configured' },
  AI_KEY_REJECTED: { status: 503, message: 'The assistant is not configured correctly' },
  AI_MODEL_UNAVAILABLE: { status: 503, message: 'The configured model is not available' },
  AI_REGION_UNSUPPORTED: { status: 503, message: 'The model service is not offered here' },
  AI_QUOTA_EXHAUSTED: { status: 429, message: 'The free quota is used up' },
  AI_PROVIDER_BUSY: { status: 429, message: 'The model service is busy' },
  AI_RATE_LIMITED: { status: 429, message: 'Too many requests' },
  AI_ALLOWANCE_USED: { status: 429, message: 'The monthly allowance is used up' },
  AI_DAILY_LIMIT: { status: 429, message: 'The daily request limit is reached' },
  AI_IN_PROGRESS: { status: 409, message: 'An answer is already being written' },
  AI_REQUEST_REJECTED: { status: 400, message: 'The model service rejected the request' },
  AI_BLOCKED: { status: 422, message: 'The model declined to answer' },
  AI_TIMEOUT: { status: 504, message: 'The answer took too long' },
  AI_UNAVAILABLE: { status: 503, message: 'The model service is unavailable' },
} as const;

export type AiErrorCode = keyof typeof aiErrors;

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    /** Seconds before another attempt can succeed. */
    readonly retryAfter?: number,
    /** For the server log only: HTTP status and the service's error names, never its text. */
    readonly reason?: string,
  ) {
    super(code);
    this.name = 'AiError';
  }
}
