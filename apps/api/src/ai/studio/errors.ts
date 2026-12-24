import { DomainError } from '../../owner-database.service.js';

/** Public outcomes of AI Studio operations (MA-DEC-044). */
export const studioErrors = {
  STUDIO_UNAVAILABLE: { status: 503, message: 'AI Studio is not configured' },
  STUDIO_FORBIDDEN: { status: 403, message: 'Your account does not have this permission' },
  STUDIO_NOT_FOUND: { status: 404, message: 'Not found' },
  STUDIO_INVALID: { status: 400, message: 'Request is not valid' },
  REVISION_CONFLICT: { status: 409, message: 'It changed since you loaded it. Reload and retry.' },
  STATE_CONFLICT: { status: 409, message: 'Not possible in the current state' },
  DUPLICATE_CONTENT: { status: 409, message: 'The same content already exists' },
  CHECKS_FAILED: { status: 422, message: 'Publication checks failed' },
  FILE_TOO_LARGE: { status: 413, message: 'The file is too large' },
  UNSUPPORTED_FILE: { status: 415, message: 'This file type is not supported' },
  EXTRACTION_FAILED: { status: 422, message: 'No readable text could be extracted' },
  INDEXING_FAILED: { status: 502, message: 'Indexing failed; the live version is unchanged' },
  EVALUATION_RUNNING: { status: 409, message: 'An evaluation is already running' },
  ACTION_EXPIRED: { status: 409, message: 'This action can no longer be run' },
} as const;

export type StudioErrorCode = keyof typeof studioErrors;

export class StudioError extends DomainError {
  constructor(
    readonly code: StudioErrorCode,
    /** Safe details for the client, such as findings or the id of a duplicate. */
    readonly detail: Record<string, unknown> = {},
  ) {
    super(code);
  }
}
