import { z } from 'zod';
import { uuidv7 } from '../identity/crypto.js';
import { IdentityError } from '../identity/errors.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';

export const supportRequest = z
  .object({
    category: z.enum([
      'ACCOUNT',
      'MESSENGER',
      'MARKETPLACE',
      'WORKSPACE',
      'BUG',
      'FEEDBACK',
      'OTHER',
    ]),
    subject: z
      .string()
      .transform((value) => value.normalize('NFC').trim())
      .pipe(z.string().min(3).max(120)),
    body: z
      .string()
      .transform((value) => value.normalize('NFC').trim())
      .pipe(z.string().min(10).max(4000)),
    workspaceId: z
      .string()
      .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
      .optional(),
  })
  .strict();

/** Membership check for workspace requests (Organizations' in-process contract). */
export type WorkspaceMembership = {
  isMember(accountId: string, workspaceId: string): Promise<boolean>;
};

/**
 * Support and feedback requests (MA-DEC-039/040): stored for the support team in the
 * `support` schema. No external ticketing provider and no email is involved.
 */
export class SupportService {
  constructor(
    private readonly database: Pick<OwnerDatabaseService, 'withOwner'>,
    private readonly workspaces: WorkspaceMembership | null,
  ) {}

  async create(accountId: string, input: z.infer<typeof supportRequest>) {
    if (input.workspaceId) {
      // Not a member: the same 404 as a workspace that does not exist.
      if (!this.workspaces || !(await this.workspaces.isMember(accountId, input.workspaceId)))
        throw new IdentityError('NOT_FOUND');
    }
    const row = await this.database.withOwner('support', (client) =>
      client.supportRequest.create({
        data: {
          id: uuidv7(),
          accountId,
          workspaceId: input.workspaceId ?? null,
          category: input.category,
          subject: input.subject,
          body: input.body,
        },
      }),
    );
    return view(row);
  }

  /** The caller's own requests only, newest first. */
  async mine(accountId: string) {
    const rows = await this.database.withOwner('support', (client) =>
      client.supportRequest.findMany({
        where: { accountId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );
    return rows.map(view);
  }
}

function view(row: {
  id: string;
  workspaceId: string | null;
  category: string;
  subject: string;
  state: string;
  createdAt: Date;
}) {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    category: row.category,
    subject: row.subject,
    state: row.state,
    createdAt: row.createdAt.toISOString(),
  };
}
