/**
 * Decides whether a proposed action may run (MA-DEC-044): the tool must exist, be available
 * and enabled, allowed for this account, and its arguments must pass the schema. A
 * consequential action is confirmed by the person before the app runs it. The record keeps the
 * tool, outcome and non-content facts only: never message text or names.
 */
import { uuidv7 } from '../../identity/crypto.js';
import type { ToolCall, ToolDeclaration } from '../provider.js';
import { atLeast, type StudioRole } from '../studio/access.js';
import { audit, type StudioDatabase } from '../studio/database.js';
import { StudioError } from '../studio/errors.js';
import { pages, parametersOf, tools, type Audience, type PageId } from './registry.js';

export type ToolPolicy = { enabled: boolean; audience: Audience; confirm: boolean };

export type Caller = {
  accountId: string;
  intent: 'USER' | 'OFFICE' | null;
  role: StudioRole | null;
};

export type Action = {
  id: string;
  tool: string;
  title: string;
  args: Record<string, unknown>;
  confirm: boolean;
  risk: 'low' | 'consequential';
  mayStartChat: boolean;
  sample: boolean;
};

export type Refusal = 'UNKNOWN' | 'UNAVAILABLE' | 'DISABLED' | 'FORBIDDEN' | 'INVALID';

export type Proposal =
  { ok: true; action: Action } | { ok: false; reason: Refusal; tool: string; title: string };

export type Source = 'model' | 'approved' | 'evaluation';

export const actionLifetimeMs = 5 * 60 * 1000;
const cacheMs = 3000;

const audienceAllows = (audience: Audience, caller: Caller) =>
  audience === 'everyone' ||
  (audience === 'office' && caller.intent === 'OFFICE') ||
  (audience === 'studio' && atLeast(caller.role, 'viewer'));

export class ToolEngine {
  private cached: { at: number; value: Map<string, ToolPolicy> } | undefined;

  constructor(private readonly db: StudioDatabase | undefined) {}

  /** The registry's rules with the administrator's settings on top. */
  async policies(): Promise<Map<string, ToolPolicy>> {
    if (this.cached && Date.now() - this.cached.at < cacheMs) return this.cached.value;
    const rows = this.db ? await this.db.read((client) => client.aiToolSetting.findMany()) : [];
    const saved = new Map(rows.map((row) => [row.toolId, row]));
    const value = new Map<string, ToolPolicy>();
    for (const tool of tools.values()) {
      const row = saved.get(tool.id);
      value.set(tool.id, {
        enabled: tool.available && (row?.enabled ?? true),
        audience: (row?.audience as Audience | undefined) ?? tool.audience,
        // A consequential action is always confirmed, whatever is stored.
        confirm: tool.risk === 'consequential' || (row?.confirm ?? tool.confirm),
      });
    }
    this.cached = { at: Date.now(), value };
    return value;
  }

  async setPolicy(actorId: string, toolId: string, change: Partial<ToolPolicy>): Promise<void> {
    const tool = tools.get(toolId);
    if (!tool || !this.db) throw new StudioError('STUDIO_NOT_FOUND');
    if (change.enabled && !tool.available) {
      throw new StudioError('STATE_CONFLICT', { reason: 'NOT_AVAILABLE' });
    }
    if (change.confirm === false && tool.risk === 'consequential') {
      throw new StudioError('STATE_CONFLICT', { reason: 'CONFIRMATION_REQUIRED' });
    }
    const current = (await this.policies()).get(toolId)!;
    const next = { ...current, ...change };
    await this.db.tx(async (tx) => {
      await tx.aiToolSetting.upsert({
        where: { toolId },
        create: { toolId, ...next, updatedBy: actorId },
        update: { ...next, updatedBy: actorId, updatedAt: new Date() },
      });
      await audit(tx, actorId, 'tool.updated', 'tool', toolId, next);
    });
    this.cached = undefined;
  }

  /** Why a tool may not be used by this caller, or undefined. */
  private async refusal(toolId: string, caller: Caller): Promise<Refusal | undefined> {
    const tool = tools.get(toolId);
    if (!tool) return 'UNKNOWN';
    if (!tool.available) return 'UNAVAILABLE';
    const policy = (await this.policies()).get(toolId)!;
    if (!policy.enabled) return 'DISABLED';
    if (!audienceAllows(policy.audience, caller)) return 'FORBIDDEN';
    return undefined;
  }

  /** The functions offered to the model for this caller. */
  async declarations(caller: Caller): Promise<ToolDeclaration[]> {
    const offered: ToolDeclaration[] = [];
    for (const tool of tools.values()) {
      if (await this.refusal(tool.id, caller)) continue;
      offered.push({
        name: tool.id,
        description: tool.description,
        parameters: parametersOf(tool),
      });
    }
    return offered;
  }

  /** Checks a proposed call. With `record`, the decision is stored for confirmation and history. */
  async propose(
    caller: Caller,
    call: ToolCall,
    source: Source,
    record: boolean,
  ): Promise<Proposal> {
    const tool = tools.get(call.name);
    let reason = await this.refusal(call.name, caller);
    let args: Record<string, unknown> = {};
    if (!reason) {
      const parsed = tool!.input.safeParse(call.args);
      if (parsed.success) args = parsed.data as Record<string, unknown>;
      else reason = 'INVALID';
    }
    if (!reason && call.name === 'navigate_to_page') {
      const page = pages[args.page as PageId] as { audience?: Audience };
      if (page.audience && !audienceAllows(page.audience, caller)) reason = 'FORBIDDEN';
    }
    const policy = tool ? (await this.policies()).get(tool.id)! : undefined;
    const id = uuidv7();
    if (record && this.db) {
      await this.db.read((client) =>
        client.aiToolAction.create({
          data: {
            id,
            accountId: caller.accountId,
            tool: (tool?.id ?? 'unknown').slice(0, 48),
            risk: tool?.risk ?? 'low',
            status: reason ? 'rejected' : 'proposed',
            source,
            summary: {
              confirm: policy?.confirm ?? false,
              fields: Object.keys(args),
              ...(args.page ? { page: String(args.page) } : {}),
              ...(args.theme ? { theme: String(args.theme) } : {}),
            },
            errorCode: reason ?? null,
            expiresAt: new Date(Date.now() + actionLifetimeMs),
          },
        }),
      );
    }
    if (reason) {
      return { ok: false, reason, tool: call.name.slice(0, 48), title: tool?.title ?? call.name };
    }
    const page = tool!.id === 'navigate_to_page' ? pages[args.page as PageId] : undefined;
    return {
      ok: true,
      action: {
        id,
        tool: tool!.id,
        title: page ? `Open ${page.title}` : tool!.title,
        args,
        confirm: policy!.confirm,
        risk: tool!.risk,
        mayStartChat: tool!.mayStartChat === true,
        sample: tool!.sample === true || (page !== undefined && 'sample' in page),
      },
    };
  }

  private async own(accountId: string, id: string) {
    if (!this.db) throw new StudioError('STUDIO_NOT_FOUND');
    const action = await this.db.read((client) =>
      client.aiToolAction.findFirst({ where: { id, accountId } }),
    );
    if (!action) throw new StudioError('STUDIO_NOT_FOUND');
    return action;
  }

  private async move(
    id: string,
    accountId: string,
    from: readonly string[],
    data: { status: string; errorCode?: string | null },
  ): Promise<void> {
    const changed = await this.db!.read((client) =>
      client.aiToolAction.updateMany({
        where: { id, accountId, status: { in: [...from] } },
        data: { ...data, updatedAt: new Date() },
      }),
    );
    if (!changed.count) throw new StudioError('ACTION_EXPIRED');
  }

  /** The person said yes. Fails if the action expired, was used or is no longer allowed. */
  async confirm(caller: Caller, id: string): Promise<void> {
    const action = await this.own(caller.accountId, id);
    if (action.expiresAt.getTime() < Date.now()) throw new StudioError('ACTION_EXPIRED');
    const refusal = await this.refusal(action.tool, caller);
    if (refusal) {
      await this.move(id, caller.accountId, ['proposed'], {
        status: 'rejected',
        errorCode: refusal,
      });
      throw new StudioError('STUDIO_FORBIDDEN', { reason: refusal });
    }
    await this.move(id, caller.accountId, ['proposed'], { status: 'confirmed' });
  }

  /** How it ended, as the app that ran it reports. */
  async finish(
    accountId: string,
    id: string,
    outcome: 'succeeded' | 'failed' | 'cancelled',
    errorCode?: string,
  ): Promise<{ tool: string }> {
    const action = await this.own(accountId, id);
    const needsConfirmation = (action.summary as { confirm?: boolean }).confirm === true;
    // A confirmed-only action can succeed only after its confirmation. It can fail or be
    // cancelled before that, for example when the person it names isn't found.
    const from =
      outcome === 'succeeded' && needsConfirmation ? ['confirmed'] : ['proposed', 'confirmed'];
    await this.move(id, accountId, from, { status: outcome, errorCode: errorCode ?? null });
    return { tool: action.tool };
  }
}
