import type { PrismaClient, Workspace } from '../generated/prisma/client.js';
import { uuidv7 } from '../identity/crypto.js';
import { IdentityError } from '../identity/errors.js';
import type { AccountIntent } from '../identity/actor.js';
import { canonicalEmail } from '../identity/rules.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { workspaceLimits, type WorkspaceRole } from './rules.js';

type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends' | '$use'
>;

/** What Organizations needs from Identity's public contract (IdentityAccess). */
export type IdentityDirectory = {
  accountForVerifiedEmail(address: string): Promise<string | null>;
  publicNames(
    ids: readonly string[],
  ): Promise<Map<string, { givenName: string | null; familyName: string | null }>>;
  activeAccounts(ids: readonly string[]): Promise<Set<string>>;
};

export type Caller = { accountId: string; intent: AccountIntent };

type Permission =
  | 'read'
  | 'edit'
  | 'policy'
  | 'members.read'
  | 'members.role'
  | 'members.remove'
  | 'invite'
  | 'audit';

/**
 * The permission table (MA-DEC-040), decided on the server from the caller's own membership
 * row. Hidden buttons in the web app are never the protection.
 */
export function allowed(
  role: WorkspaceRole,
  permission: Permission,
  workspace: Pick<Workspace, 'invitePolicy' | 'memberDirectory'>,
): boolean {
  switch (permission) {
    case 'read':
      return true;
    case 'edit':
    case 'audit':
      return role === 'OWNER' || role === 'ADMIN';
    case 'policy':
    case 'members.role':
      return role === 'OWNER';
    case 'members.read':
      return workspace.memberDirectory === 'MEMBERS' || role !== 'MEMBER';
    case 'members.remove':
      return role === 'OWNER' || role === 'ADMIN';
    case 'invite':
      return role === 'OWNER' || (role === 'ADMIN' && workspace.invitePolicy === 'ADMINS');
  }
}

const roleOf = (value: string): WorkspaceRole =>
  value === 'OWNER' || value === 'ADMIN' ? value : 'MEMBER';

function view(workspace: Workspace, role: WorkspaceRole) {
  return {
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    language: workspace.language,
    region: workspace.region,
    timeZone: workspace.timeZone,
    invitePolicy: workspace.invitePolicy,
    memberDirectory: workspace.memberDirectory,
    version: workspace.version,
    createdAt: workspace.createdAt.toISOString(),
    role,
    permissions: {
      edit: allowed(role, 'edit', workspace),
      policy: allowed(role, 'policy', workspace),
      readMembers: allowed(role, 'members.read', workspace),
      changeRoles: allowed(role, 'members.role', workspace),
      removeMembers: allowed(role, 'members.remove', workspace),
      invite: allowed(role, 'invite', workspace),
      audit: allowed(role, 'audit', workspace),
    },
  };
}

export type WorkspaceView = ReturnType<typeof view>;

/** Masks an address for lists: the inviter typed it, others only need to recognize it. */
function masked(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, local.length - 2)))}@${domain}`;
}

/**
 * Office workspaces (MA-DEC-040): one per Office account, its members and roles, account-bound
 * invitations and an append-only audit trail. Every answer about a workspace the caller is not
 * a member of is 404, so other workspaces cannot even be confirmed to exist.
 */
export class WorkspaceService {
  constructor(
    private readonly database: Pick<OwnerDatabaseService, 'withOwner'>,
    private readonly identity: IdentityDirectory,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private read<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('organizations', operation);
  }

  private tx<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
    return this.database.withOwner('organizations', (client) =>
      client.$transaction(operation, { maxWait: 2500, timeout: 5000 }),
    );
  }

  /** The caller's membership, or 404. The workspace row is locked when `lock` is set. */
  private async membership(tx: Tx, workspaceId: string, accountId: string, lock = false) {
    if (lock)
      await tx.$queryRaw`SELECT id FROM organizations.workspace WHERE id = ${workspaceId}::uuid FOR UPDATE`;
    const member = await tx.workspaceMember.findUnique({
      where: { workspaceId_accountId: { workspaceId, accountId } },
      include: { workspace: true },
    });
    if (!member) throw new IdentityError('NOT_FOUND');
    return { role: roleOf(member.role), workspace: member.workspace };
  }

  private async require(
    tx: Tx,
    workspaceId: string,
    accountId: string,
    permission: Permission,
    lock = false,
  ) {
    const found = await this.membership(tx, workspaceId, accountId, lock);
    if (!allowed(found.role, permission, found.workspace)) throw new IdentityError('FORBIDDEN');
    return found;
  }

  private audit(
    tx: Tx,
    workspaceId: string,
    actorAccountId: string,
    action: string,
    targetAccountId: string | null = null,
  ) {
    return tx.workspaceAuditEvent.create({
      data: { id: uuidv7(), workspaceId, actorAccountId, action, targetAccountId },
    });
  }

  /** Workspaces the caller belongs to, for the workspace switcher. */
  async list(caller: Caller): Promise<WorkspaceView[]> {
    const rows = await this.read((client) =>
      client.workspaceMember.findMany({
        where: { accountId: caller.accountId },
        include: { workspace: true },
        orderBy: { joinedAt: 'asc' },
        take: 50,
      }),
    );
    return rows.map((row) => view(row.workspace, roleOf(row.role)));
  }

  /** Only an Office account creates a workspace, and only one; it becomes its owner. */
  async create(caller: Caller, input: { name: string }): Promise<WorkspaceView> {
    if (caller.intent !== 'OFFICE') throw new IdentityError('FORBIDDEN');
    const id = uuidv7();
    try {
      const workspace = await this.tx(async (tx) => {
        const created = await tx.workspace.create({
          data: { id, ownerAccountId: caller.accountId, name: input.name },
        });
        await tx.workspaceMember.create({
          data: { workspaceId: id, accountId: caller.accountId, role: 'OWNER' },
        });
        await this.audit(tx, id, caller.accountId, 'workspace.created');
        return created;
      });
      return view(workspace, 'OWNER');
    } catch (error) {
      if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')
        throw new IdentityError('STATE_CONFLICT', {
          fields: [{ field: 'workspace', code: 'ALREADY_EXISTS' }],
        });
      throw error;
    }
  }

  async get(caller: Caller, workspaceId: string): Promise<WorkspaceView> {
    const found = await this.read((client) =>
      this.membership(client as unknown as Tx, workspaceId, caller.accountId),
    );
    return view(found.workspace, found.role);
  }

  /** Partial update with an optimistic version. Policies are owner-only. */
  async update(
    caller: Caller,
    workspaceId: string,
    version: number,
    patch: {
      name?: string | undefined;
      description?: string | undefined;
      language?: 'en' | undefined;
      region?: string | null | undefined;
      timeZone?: string | null | undefined;
      invitePolicy?: 'OWNER' | 'ADMINS' | undefined;
      memberDirectory?: 'MEMBERS' | 'ADMINS' | undefined;
    },
  ): Promise<WorkspaceView> {
    const policy = patch.invitePolicy !== undefined || patch.memberDirectory !== undefined;
    const data = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    return this.tx(async (tx) => {
      const { role, workspace } = await this.require(
        tx,
        workspaceId,
        caller.accountId,
        policy ? 'policy' : 'edit',
        true,
      );
      if (workspace.version !== version) throw new IdentityError('STATE_CONFLICT');
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: { ...data, version: { increment: 1 }, updatedAt: this.now() },
      });
      await this.audit(
        tx,
        workspaceId,
        caller.accountId,
        policy ? 'policy.updated' : 'workspace.updated',
      );
      return view(updated, role);
    });
  }

  /** Members with their public names; subject to the workspace's member directory policy. */
  async members(caller: Caller, workspaceId: string) {
    const rows = await this.tx(async (tx) => {
      await this.require(tx, workspaceId, caller.accountId, 'members.read');
      return tx.workspaceMember.findMany({
        where: { workspaceId },
        orderBy: [{ joinedAt: 'asc' }],
        take: workspaceLimits.members,
      });
    });
    const names = await this.identity.publicNames(rows.map((row) => row.accountId));
    return rows.map((row) => {
      const name = names.get(row.accountId);
      const display = [name?.givenName, name?.familyName].filter(Boolean).join(' ').trim();
      return {
        accountId: row.accountId,
        name: display || null,
        role: roleOf(row.role),
        joinedAt: row.joinedAt.toISOString(),
        you: row.accountId === caller.accountId,
      };
    });
  }

  /** Owner only: makes a member an administrator or back. The owner's own role never moves. */
  async changeRole(
    caller: Caller,
    workspaceId: string,
    accountId: string,
    role: 'ADMIN' | 'MEMBER',
  ) {
    await this.tx(async (tx) => {
      await this.require(tx, workspaceId, caller.accountId, 'members.role', true);
      const target = await tx.workspaceMember.findUnique({
        where: { workspaceId_accountId: { workspaceId, accountId } },
      });
      if (!target) throw new IdentityError('NOT_FOUND');
      if (target.role === 'OWNER') throw new IdentityError('FORBIDDEN');
      if (target.role === role) return;
      await tx.workspaceMember.update({
        where: { workspaceId_accountId: { workspaceId, accountId } },
        data: { role },
      });
      await this.audit(
        tx,
        workspaceId,
        caller.accountId,
        `member.role.${role.toLowerCase()}`,
        accountId,
      );
    });
  }

  /**
   * Removes a member, or lets a member leave. The owner removes anyone but themself; an
   * administrator removes members only; nobody removes the owner.
   */
  async removeMember(caller: Caller, workspaceId: string, accountId: string) {
    await this.tx(async (tx) => {
      const self = accountId === caller.accountId;
      const { role } = await this.membership(tx, workspaceId, caller.accountId, true);
      const target = await tx.workspaceMember.findUnique({
        where: { workspaceId_accountId: { workspaceId, accountId } },
      });
      if (!target) throw new IdentityError('NOT_FOUND');
      if (target.role === 'OWNER') throw new IdentityError('FORBIDDEN');
      if (!self) {
        if (role === 'MEMBER') throw new IdentityError('FORBIDDEN');
        if (role === 'ADMIN' && target.role !== 'MEMBER') throw new IdentityError('FORBIDDEN');
      }
      await tx.workspaceMember.delete({
        where: { workspaceId_accountId: { workspaceId, accountId } },
      });
      await this.audit(
        tx,
        workspaceId,
        caller.accountId,
        self ? 'member.left' : 'member.removed',
        accountId,
      );
    });
  }

  private expired(invitation: { state: string; expiresAt: Date }) {
    return invitation.state === 'PENDING' && invitation.expiresAt <= this.now();
  }

  /** Invitations of a workspace, for those who may invite. Addresses are masked. */
  async invitations(caller: Caller, workspaceId: string) {
    const rows = await this.tx(async (tx) => {
      await this.require(tx, workspaceId, caller.accountId, 'invite');
      return tx.workspaceInvitation.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
    });
    return rows.map((row) => ({
      id: row.id,
      email: masked(row.inviteeEmail),
      role: row.role,
      state: this.expired(row) ? 'EXPIRED' : row.state,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  /**
   * Invites an address. The answer is the same whether or not an account has it; the
   * invitation reaches only the ACTIVE account Identity finds for it now. One open invitation
   * per address; only the owner invites administrators.
   */
  async invite(
    caller: Caller,
    workspaceId: string,
    input: { email: string; role: 'ADMIN' | 'MEMBER' },
  ) {
    const email = canonicalEmail(input.email);
    if (!email)
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'email', code: 'EMAIL_INVALID' }],
      });
    const inviteeAccountId = await this.identity.accountForVerifiedEmail(email);
    const id = uuidv7();
    const now = this.now();
    try {
      return await this.tx(async (tx) => {
        const { role } = await this.require(tx, workspaceId, caller.accountId, 'invite', true);
        if (input.role === 'ADMIN' && role !== 'OWNER') throw new IdentityError('FORBIDDEN');
        if (inviteeAccountId) {
          const member = await tx.workspaceMember.findUnique({
            where: { workspaceId_accountId: { workspaceId, accountId: inviteeAccountId } },
          });
          if (member)
            throw new IdentityError('STATE_CONFLICT', {
              fields: [{ field: 'email', code: 'ALREADY_MEMBER' }],
            });
        }
        // An expired invitation no longer blocks a new one.
        await tx.workspaceInvitation.updateMany({
          where: { workspaceId, inviteeEmail: email, state: 'PENDING', expiresAt: { lte: now } },
          data: { state: 'EXPIRED', decidedAt: now },
        });
        const open = await tx.workspaceInvitation.count({
          where: { workspaceId, state: 'PENDING' },
        });
        if (open >= workspaceLimits.pendingInvitations)
          throw new IdentityError('STATE_CONFLICT', {
            fields: [{ field: 'invitations', code: 'TOO_MANY' }],
          });
        const created = await tx.workspaceInvitation.create({
          data: {
            id,
            workspaceId,
            inviteeEmail: email,
            inviteeAccountId,
            role: input.role,
            invitedBy: caller.accountId,
            expiresAt: new Date(now.getTime() + workspaceLimits.invitationDays * 86_400_000),
          },
        });
        await this.audit(tx, workspaceId, caller.accountId, 'invitation.created');
        return {
          id: created.id,
          email: masked(email),
          role: created.role,
          state: created.state,
          createdAt: created.createdAt.toISOString(),
          expiresAt: created.expiresAt.toISOString(),
        };
      });
    } catch (error) {
      if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')
        throw new IdentityError('STATE_CONFLICT', {
          fields: [{ field: 'email', code: 'ALREADY_INVITED' }],
        });
      throw error;
    }
  }

  async cancelInvitation(caller: Caller, workspaceId: string, invitationId: string) {
    await this.tx(async (tx) => {
      await this.require(tx, workspaceId, caller.accountId, 'invite');
      const result = await tx.workspaceInvitation.updateMany({
        where: { id: invitationId, workspaceId, state: 'PENDING' },
        data: { state: 'CANCELLED', decidedAt: this.now() },
      });
      if (!result.count) throw new IdentityError('NOT_FOUND');
      await this.audit(tx, workspaceId, caller.accountId, 'invitation.cancelled');
    });
  }

  /** Open, unexpired invitations addressed to the caller's account. */
  async myInvitations(caller: Caller) {
    const rows = await this.read((client) =>
      client.workspaceInvitation.findMany({
        where: {
          inviteeAccountId: caller.accountId,
          state: 'PENDING',
          expiresAt: { gt: this.now() },
        },
        include: { workspace: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );
    return rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      workspaceName: row.workspace.name,
      role: row.role,
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  /**
   * Accepts or declines an invitation addressed to the caller. Anyone else's invitation, or one
   * that expired or was cancelled, is 404. Accepting creates the membership in one step.
   */
  async decide(caller: Caller, invitationId: string, accept: boolean) {
    const active = await this.identity.activeAccounts([caller.accountId]);
    if (!active.has(caller.accountId)) throw new IdentityError('FORBIDDEN');
    return this.tx(async (tx) => {
      const invitation = await tx.workspaceInvitation.findFirst({
        where: {
          id: invitationId,
          inviteeAccountId: caller.accountId,
          state: 'PENDING',
          expiresAt: { gt: this.now() },
        },
      });
      if (!invitation) throw new IdentityError('NOT_FOUND');
      await tx.$queryRaw`SELECT id FROM organizations.workspace WHERE id = ${invitation.workspaceId}::uuid FOR UPDATE`;
      const claimed = await tx.workspaceInvitation.updateMany({
        where: { id: invitation.id, state: 'PENDING' },
        data: {
          state: accept ? 'ACCEPTED' : 'DECLINED',
          decidedAt: this.now(),
          acceptedBy: accept ? caller.accountId : null,
        },
      });
      if (!claimed.count) throw new IdentityError('NOT_FOUND');
      if (!accept) {
        await this.audit(tx, invitation.workspaceId, caller.accountId, 'invitation.declined');
        return { workspaceId: invitation.workspaceId, joined: false };
      }
      const count = await tx.workspaceMember.count({
        where: { workspaceId: invitation.workspaceId },
      });
      if (count >= workspaceLimits.members)
        throw new IdentityError('STATE_CONFLICT', {
          fields: [{ field: 'members', code: 'TOO_MANY' }],
        });
      const existing = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_accountId: {
            workspaceId: invitation.workspaceId,
            accountId: caller.accountId,
          },
        },
      });
      if (!existing)
        await tx.workspaceMember.create({
          data: {
            workspaceId: invitation.workspaceId,
            accountId: caller.accountId,
            role: invitation.role,
          },
        });
      await this.audit(
        tx,
        invitation.workspaceId,
        caller.accountId,
        'invitation.accepted',
        caller.accountId,
      );
      return { workspaceId: invitation.workspaceId, joined: true };
    });
  }

  /** The audit trail, newest first, for the owner and administrators. */
  async auditTrail(caller: Caller, workspaceId: string) {
    const rows = await this.tx(async (tx) => {
      await this.require(tx, workspaceId, caller.accountId, 'audit');
      return tx.workspaceAuditEvent.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: workspaceLimits.auditPage,
      });
    });
    const ids = [
      ...new Set(rows.flatMap((row) => [row.actorAccountId, row.targetAccountId ?? []].flat())),
    ];
    const names = await this.identity.publicNames(ids);
    const nameOf = (id: string | null) => {
      if (!id) return null;
      const name = names.get(id);
      return [name?.givenName, name?.familyName].filter(Boolean).join(' ').trim() || 'A member';
    };
    return rows.map((row) => ({
      id: row.id,
      action: row.action,
      actor: nameOf(row.actorAccountId),
      target: nameOf(row.targetAccountId),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** For other modules (support): whether the account is a member of the workspace. */
  async isMember(accountId: string, workspaceId: string): Promise<boolean> {
    const row = await this.read((client) =>
      client.workspaceMember.findUnique({
        where: { workspaceId_accountId: { workspaceId, accountId } },
        select: { accountId: true },
      }),
    );
    return Boolean(row);
  }
}
