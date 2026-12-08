import { DomainError } from '../owner-database.service.js';

/** Messenger outcomes, mapped to the API contract's error envelope (MA-CONTRACT-002). */
export type MessengerErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'STATE_CONFLICT'
  | 'RATE_LIMITED'
  | 'DEPENDENCY_UNAVAILABLE';

/**
 * `reason` is a stable, non-sensitive refinement the UI may use (for example
 * `PROFILE_REQUIRED`, `USERNAME_TAKEN`, `CANNOT_MESSAGE`, `IDEMPOTENCY_MISMATCH`).
 */
export class MessengerError extends DomainError {
  constructor(
    readonly code: MessengerErrorCode,
    readonly reason?: string,
    readonly retryAfter?: number,
  ) {
    super(code);
  }
}

export const messengerStatus: Record<MessengerErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  STATE_CONFLICT: 409,
  RATE_LIMITED: 429,
  DEPENDENCY_UNAVAILABLE: 503,
};

export const messengerMessages: Record<MessengerErrorCode, string> = {
  VALIDATION_FAILED: 'Request is not valid',
  UNAUTHENTICATED: 'Sign in to continue',
  FORBIDDEN: 'Access denied',
  NOT_FOUND: 'Resource not found',
  STATE_CONFLICT: 'Request conflicts with the current state',
  RATE_LIMITED: 'Too many requests',
  DEPENDENCY_UNAVAILABLE: 'Service temporarily unavailable',
};
