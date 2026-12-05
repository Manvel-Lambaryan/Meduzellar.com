import { DomainError } from '../owner-database.service.js';

/** Identity outcomes mapped to the contract's public codes by the controller. */
export type IdentityErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'STATE_CONFLICT'
  | 'RATE_LIMITED'
  | 'DEPENDENCY_UNAVAILABLE'
  | 'BOT_CHECK_FAILED'
  | 'PRECONDITION_REQUIRED';

export class IdentityError extends DomainError {
  constructor(
    readonly code: IdentityErrorCode,
    readonly detail: {
      retryAfter?: number;
      fields?: Array<{ field: string; code: string }>;
      attemptsLeft?: number;
    } = {},
  ) {
    super(code);
  }
}

export const statusOf: Record<IdentityErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  BOT_CHECK_FAILED: 403,
  NOT_FOUND: 404,
  STATE_CONFLICT: 409,
  PRECONDITION_REQUIRED: 428,
  RATE_LIMITED: 429,
  DEPENDENCY_UNAVAILABLE: 503,
};
