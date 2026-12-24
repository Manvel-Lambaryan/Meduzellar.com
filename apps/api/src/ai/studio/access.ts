/**
 * Who may do what in AI Studio (MA-DEC-044). Owners come from server configuration; they give
 * other accounts the admin, editor or viewer role. Every studio route checks its minimum role
 * on the server.
 */
import { StudioError } from './errors.js';
import { audit, type StudioDatabase } from './database.js';

export const studioRoles = ['viewer', 'editor', 'admin', 'owner'] as const;
export type StudioRole = (typeof studioRoles)[number];

/** viewer: read; editor: drafts and testing; admin: publish and tools; owner: members. */
export const atLeast = (role: StudioRole | null, needed: StudioRole): boolean =>
  role !== null && studioRoles.indexOf(role) >= studioRoles.indexOf(needed);

export type Member = {
  accountId: string;
  role: StudioRole;
  /** Owners are set in server configuration and cannot be changed here. */
  fixed: boolean;
};

export class StudioAccess {
  constructor(
    private readonly ownerIds: ReadonlySet<string>,
    private readonly db: StudioDatabase,
  ) {}

  async role(accountId: string): Promise<StudioRole | null> {
    if (this.ownerIds.has(accountId.toLowerCase())) return 'owner';
    const member = await this.db.read((client) =>
      client.aiMember.findUnique({ where: { accountId }, select: { role: true } }),
    );
    const role = member?.role;
    return role === 'admin' || role === 'editor' || role === 'viewer' ? role : null;
  }

  async require(accountId: string, needed: StudioRole): Promise<StudioRole> {
    const role = await this.role(accountId);
    if (!atLeast(role, needed)) throw new StudioError('STUDIO_FORBIDDEN', { required: needed });
    return role!;
  }

  async members(): Promise<Member[]> {
    const rows = await this.db.read((client) =>
      client.aiMember.findMany({ orderBy: { createdAt: 'asc' } }),
    );
    return [
      ...[...this.ownerIds].map((accountId): Member => ({ accountId, role: 'owner', fixed: true })),
      ...rows
        .filter((row) => !this.ownerIds.has(row.accountId.toLowerCase()))
        .map((row): Member => ({
          accountId: row.accountId,
          role: row.role as StudioRole,
          fixed: false,
        })),
    ];
  }

  async setMember(
    actorId: string,
    accountId: string,
    role: Exclude<StudioRole, 'owner'>,
  ): Promise<void> {
    if (this.ownerIds.has(accountId.toLowerCase())) throw new StudioError('STATE_CONFLICT');
    await this.db.tx(async (tx) => {
      await tx.aiMember.upsert({
        where: { accountId },
        create: { accountId, role, addedBy: actorId },
        update: { role, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'member.set', 'member', accountId, { role });
    });
  }

  async removeMember(actorId: string, accountId: string): Promise<void> {
    await this.db.tx(async (tx) => {
      const removed = await tx.aiMember.deleteMany({ where: { accountId } });
      if (!removed.count) throw new StudioError('STUDIO_NOT_FOUND');
      await audit(tx, actorId, 'member.removed', 'member', accountId);
    });
  }
}
