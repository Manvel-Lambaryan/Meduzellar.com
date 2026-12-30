import { z } from 'zod';
import { recheckRequestActor } from './privacy.js';
import type { Actor } from '../identity/actor.js';
import { create, decode, limits, personal } from './contracts.js';
import { IdentityError } from '../identity/errors.js';
import { deny } from './operations.js';
import type { FeedRepository, Posts, Sql } from './repository.js';
import type { FeedService } from './service.js';
import {
  draftBody,
  type DraftBody,
  type draftSave,
  type draftAction,
  type draftQuery,
  type chunkInput,
} from './draft-contract.js';

type DraftRow = {
  id: string;
  actor_kind: string;
  actor_id: string;
  employee_id: string | null;
  scope: string;
  payload: DraftBody;
  version: number;
  updated_at: Date;
  expires_at: Date;
  quarantine_until: Date | null;
  disposition: string;
  published_id: string | null;
  live: boolean;
  warning: boolean;
};
type DraftRepository = Pick<FeedRepository, 'transaction'>;
const officeDraftPermissions = z.object({
  edit: z.boolean(),
  shared: z.boolean(),
  share: z.boolean(),
  quarantine: z.boolean(),
});
export interface OfficeDraftAccess {
  permissions(
    employee: string,
    office: string,
  ): Promise<z.infer<typeof officeDraftPermissions> | null>;
}
type Owner = {
  employee: string;
  id: string;
  kind: 'person' | 'office';
  permissions: Awaited<ReturnType<OfficeDraftAccess['permissions']>>;
};
const days = limits.draft.expirationDays;
const pageSize = 20;
const renewable = 'active';
export class DraftService {
  constructor(
    private readonly repo: DraftRepository,
    private readonly feed: Pick<FeedService, 'publishIn' | 'read'> &
      Partial<Pick<FeedService, 'draftAccount'>>,
    private readonly office?: OfficeDraftAccess,
  ) {}
  private async owner(actor: Actor, office?: string): Promise<Owner> {
    if (!office) {
      const employee = personal(actor);
      await this.feed.draftAccount?.(employee);
      return { employee, id: employee, kind: 'person', permissions: null };
    }
    if (actor.kind !== 'active') deny('FORBIDDEN');
    await this.feed.draftAccount?.(actor.accountId);
    const permissions = await this.officePermissions(actor.accountId, office);
    if (!permissions?.edit && !permissions?.quarantine && !permissions?.shared) deny('FORBIDDEN');
    return { employee: actor.accountId, id: office, kind: 'office', permissions };
  }
  private async officePermissions(employee: string, office: string) {
    const result = officeDraftPermissions.safeParse(
      await this.office?.permissions(employee, office),
    );
    return result.success ? result.data : null;
  }
  private async confirmed<T>(actor: Actor, owner: Owner, operation: (posts: Posts) => Promise<T>) {
    return this.repo.transaction(async (posts) => {
      const result = await operation(posts);
      const current = await this.owner(actor, owner.kind === 'office' ? owner.id : undefined);
      if (
        owner.permissions &&
        current.permissions &&
        (Object.keys(owner.permissions) as Array<keyof NonNullable<Owner['permissions']>>).some(
          (permission) => owner.permissions?.[permission] !== current.permissions?.[permission],
        )
      )
        deny('STATE_CONFLICT');
      await recheckRequestActor(actor);
      return result;
    });
  }
  private async lock(sql: Sql, o: Owner) {
    await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${o.kind + ':' + o.id},5))`;
  }
  private async find(sql: Sql, o: Owner, id: string, write = false) {
    if (write)
      await sql.$queryRaw`SELECT id FROM professional_network.feed_draft WHERE id=${id}::uuid AND actor_kind=${o.kind} AND actor_id=${o.id}::uuid FOR UPDATE`;
    const [d] = await sql.$queryRaw<
      DraftRow[]
    >`SELECT *, least(expires_at,coalesce(quarantine_until,expires_at))>clock_timestamp() live, expires_at<=clock_timestamp()+make_interval(days=>${limits.draft.warnDays}::int) warning FROM professional_network.feed_draft WHERE id=${id}::uuid AND actor_kind=${o.kind} AND actor_id=${o.id}::uuid`;
    if (d && o.kind === 'office') {
      const allowed =
        d.scope === 'quarantine'
          ? o.permissions?.quarantine
          : d.scope === 'shared'
            ? o.permissions?.shared
            : d.employee_id === o.employee && o.permissions?.edit;
      if (!allowed) deny('NOT_FOUND');
    }
    return d;
  }
  private terminal(d: DraftRow) {
    if (d.published_id) return 'published';
    if (d.disposition === 'deleted') return 'deleted';
    if (!d.live || d.disposition === 'expired') return 'expired';
    return null;
  }
  private async show(sql: Sql, d: DraftRow) {
    const terminal = this.terminal(d);
    if (terminal) return { id: d.id, version: d.version, state: terminal };
    const media = await sql.$queryRaw<
      { id: string; state: string; received: number; bytes: number }[]
    >`SELECT r.ref id,CASE WHEN m.id IS NULL THEN 'UNAVAILABLE' WHEN m.state IN ('CREATED','UPLOADING') AND m.touched<=clock_timestamp()-make_interval(hours=>${limits.draft.uploadHours}::int) THEN 'EXPIRED' ELSE m.state END state,coalesce(m.received,0) received,coalesce(m.bytes,0) bytes FROM professional_network.feed_draft_media r LEFT JOIN professional_network.feed_media m ON m.id=r.ref WHERE r.draft_id=${d.id}::uuid`;
    return {
      id: d.id,
      version: d.version,
      state: 'active',
      scope: d.scope,
      body: d.payload,
      updatedAt: d.updated_at.toISOString(),
      expiresAt: d.expires_at.toISOString(),
      warning: d.warning,
      media: d.payload.media.map((id) => media.find((m) => m.id === id)).filter(Boolean),
    };
  }
  private async usage(sql: Sql, o: Owner, employee?: string) {
    const [result] = await sql.$queryRaw<{ count: number; bytes: string }[]>`
     WITH kept AS(SELECT id FROM professional_network.feed_draft WHERE actor_kind=${o.kind} AND actor_id=${o.id}::uuid AND disposition='active' AND published_id IS NULL AND least(expires_at,coalesce(quarantine_until,expires_at))>clock_timestamp()
       AND (${!employee}::boolean OR (employee_id=${employee ?? null}::uuid AND scope='private'))),
     refs AS(SELECT r.ref,max(r.bytes) bytes FROM professional_network.feed_draft_media r JOIN kept ON kept.id=r.draft_id
       WHERE NOT EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.ref=r.ref::text AND i.kind IN ('image','video')) AND NOT EXISTS(SELECT 1 FROM professional_network.feed_comment_image c WHERE c.ref=r.ref) GROUP BY r.ref)
     SELECT (SELECT count(*)::int FROM kept) count,(SELECT coalesce(sum(bytes),0)::text FROM refs) bytes`;
    const [countLimit, byteLimit] = employee
      ? limits.draft.employee
      : o.kind === 'office'
        ? limits.draft.office
        : limits.draft.personal;
    const count = result!.count,
      bytes = Number(result!.bytes);
    return {
      count,
      bytes,
      countLimit,
      byteLimit,
      remainingCount: Math.max(0, countLimit - count),
      remainingBytes: Math.max(0, byteLimit - bytes),
      warning:
        count >= countLimit * limits.draft.warningRatio ||
        bytes >= byteLimit * limits.draft.warningRatio,
    };
  }
  async list(actor: Actor, q: z.infer<typeof draftQuery>) {
    const o = await this.owner(actor, q.office),
      cursor = decode(q.cursor);
    return this.confirmed(actor, o, async ({ sql }) => {
      const rows = await sql.$queryRaw<
        {
          id: string;
          version: number;
          scope: string;
          summary: string;
          primary: string;
          updated_at: Date;
          expires_at: Date;
          warning: boolean;
        }[]
      >`
     SELECT id,version,scope,left(payload->>'text',180) summary,payload->>'primary' "primary",updated_at,expires_at,expires_at<=clock_timestamp()+make_interval(days=>${limits.draft.warnDays}::int) warning
     FROM professional_network.feed_draft WHERE actor_kind=${o.kind} AND actor_id=${o.id}::uuid AND disposition='active' AND published_id IS NULL
     AND least(expires_at,coalesce(quarantine_until,expires_at))>clock_timestamp()
     AND (${o.kind === 'person'}::boolean OR (scope='private' AND employee_id=${o.employee}::uuid AND ${!!o.permissions?.edit}) OR (scope='shared' AND ${!!o.permissions?.shared}) OR (scope='quarantine' AND ${!!o.permissions?.quarantine}))
     AND strpos(lower(coalesce(payload->>'text','')),lower(${q.search ?? ''}))>0
     AND (${!cursor}::boolean OR CASE WHEN ${q.order === 'oldest'} THEN (updated_at,id)>(${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid)
     ELSE (updated_at,id)<(${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid) END)
     ORDER BY CASE WHEN ${q.order === 'oldest'} THEN updated_at END ASC,CASE WHEN ${q.order === 'oldest'} THEN id END ASC,updated_at DESC,id DESC LIMIT ${pageSize + 1}`;
      const items = rows.slice(0, pageSize).map(({ updated_at, expires_at, ...r }) => ({
        ...r,
        updatedAt: updated_at.toISOString(),
        expiresAt: expires_at.toISOString(),
      }));
      const last = items.at(-1);
      return {
        items,
        cursor: rows.length > pageSize && last ? last.updatedAt + '_' + last.id : null,
        usage: await this.usage(sql, o),
        ...(o.kind === 'office' ? { employee: await this.usage(sql, o, o.employee) } : {}),
      };
    });
  }
  async get(actor: Actor, key: string, office?: string) {
    const o = await this.owner(actor, office);
    const result = await this.confirmed(actor, o, async ({ sql }) => {
      const d = await this.find(sql, o, key);
      if (!d) deny('NOT_FOUND');
      return { view: await this.show(sql, d), published: d.published_id };
    });
    if (result.published) {
      // A publication receipt does not grant access to an archived, deleted or restricted post.
      try {
        const post = await this.feed.read(actor, result.published);
        if (post.items.length) {
          await recheckRequestActor(actor);
          return { ...result.view, postId: result.published };
        }
      } catch {
        /* Keep receipt private. */
      }
    }
    await recheckRequestActor(actor);
    return result.view;
  }
  async chunk(actor: Actor, c: z.infer<typeof chunkInput>) {
    if (actor.kind !== 'active') deny('FORBIDDEN');
    const owner = actor.accountId;
    await this.feed.draftAccount?.(owner);
    return this.repo.transaction(async ({ sql }) => {
      await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${owner},6))`;
      await sql.$executeRaw`DELETE FROM professional_network.feed_draft_chunk WHERE owner_id=${owner}::uuid AND created_at<clock_timestamp()-interval '1 hour'`;
      const [size] = await sql.$queryRaw<
        { n: number }[]
      >`SELECT count(*)::int n FROM professional_network.feed_draft_chunk WHERE owner_id=${owner}::uuid`;
      const [old] = await sql.$queryRaw<
        { body: string }[]
      >`SELECT body FROM professional_network.feed_draft_chunk WHERE owner_id=${owner}::uuid AND transfer_id=${c.transfer}::uuid AND part=${c.part}::int`;
      if (old) {
        if (old.body !== c.body) deny('STATE_CONFLICT');
        await this.feed.draftAccount?.(owner);
        await recheckRequestActor(actor);
        return { stored: true };
      }
      if (size!.n >= 24) deny('STATE_CONFLICT');
      await sql.$executeRaw`INSERT INTO professional_network.feed_draft_chunk(owner_id,transfer_id,part,body) VALUES(${owner}::uuid,${c.transfer}::uuid,${c.part}::int,${c.body})`;
      await this.feed.draftAccount?.(owner);
      await recheckRequestActor(actor);
      return { stored: true };
    });
  }
  async save(actor: Actor, key: string, input: z.infer<typeof draftSave>) {
    const o = await this.owner(actor, input.office);
    return this.confirmed(actor, o, async ({ sql }) => {
      await this.lock(sql, o);
      const d = await this.find(sql, o, key, true);
      if (d && this.terminal(d)) return this.show(sql, d);
      if (d?.scope === 'quarantine' || (o.kind === 'office' && !o.permissions?.edit)) deny();
      let body = input.body;
      const transfer = input.transfer;
      if (!body && transfer) {
        const rows = await sql.$queryRaw<
          { part: number; body: string }[]
        >`SELECT part,body FROM professional_network.feed_draft_chunk WHERE owner_id=${o.employee}::uuid AND transfer_id=${transfer}::uuid AND created_at>clock_timestamp()-interval '1 hour' ORDER BY part`;
        if (rows.length !== input.parts || rows.some((r, i) => r.part !== i))
          deny('STATE_CONFLICT');
        try {
          const parsed = draftBody.safeParse(JSON.parse(rows.map((r) => r.body).join('')));
          if (parsed.success) body = parsed.data;
        } catch {
          /* Invalid payload. */
        }
      }
      if (
        !body ||
        (o.kind === 'person' && body.audience === 'Office Members') ||
        (o.kind === 'office' && ['Connections', 'Only Me'].includes(body.audience))
      )
        deny('VALIDATION_FAILED');
      const json = JSON.stringify(body);
      if (d) {
        const [same] = await sql.$queryRaw<
          { same: boolean }[]
        >`SELECT payload=${json}::jsonb same FROM professional_network.feed_draft WHERE id=${key}::uuid`;
        if (same?.same && (input.version === d.version || input.version + 1 === d.version)) {
          if (transfer) await this.clearChunks(sql, o, transfer);
          return this.show(sql, d);
        }
      }
      if ((d?.version ?? 0) !== input.version) deny('STATE_CONFLICT');
      const before = await this.usage(sql, o);
      const privateOwner =
        o.kind === 'office' && (d?.scope ?? 'private') === 'private'
          ? (d?.employee_id ?? o.employee)
          : undefined;
      const employeeBefore = privateOwner ? await this.usage(sql, o, privateOwner) : undefined;
      if (
        !d &&
        (before.count >= before.countLimit ||
          (employeeBefore && employeeBefore.count >= employeeBefore.countLimit))
      )
        return { state: 'draft-limit' };
      const refs = await sql.$queryRaw<
        { id: string; mime: string; bytes: number; state: string }[]
      >`SELECT id,mime,bytes,state FROM professional_network.feed_media WHERE owner_kind=${o.kind} AND owner_id=${o.id}::uuid AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(body.media)}::jsonb)) ORDER BY id FOR SHARE`;
      if (
        refs.length !== body.media.length ||
        refs.filter((r) => r.mime.startsWith('video/')).length > limits.post.videos ||
        refs.filter((r) => r.mime.startsWith('image/')).length > limits.post.images
      )
        deny('VALIDATION_FAILED');
      if (d)
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET payload=${json}::jsonb,version=version+1,updated_at=now(),expires_at=now()+make_interval(days=>${days}::int),warned_at=NULL WHERE id=${key}::uuid`;
      else
        await sql.$executeRaw`INSERT INTO professional_network.feed_draft(id,actor_kind,actor_id,employee_id,scope,payload,version,updated_at,expires_at) VALUES(${key}::uuid,${o.kind},${o.id}::uuid,${o.kind === 'office' ? o.employee : null}::uuid,'private',${json}::jsonb,1,now(),now()+make_interval(days=>${days}::int)) ON CONFLICT DO NOTHING`.then(
          (n) => {
            if (!n) deny('STATE_CONFLICT');
          },
        );
      await sql.$executeRaw`DELETE FROM professional_network.feed_draft_media WHERE draft_id=${key}::uuid`;
      for (const ref of refs)
        await sql.$executeRaw`INSERT INTO professional_network.feed_draft_media(draft_id,ref,bytes,complete,updated_at) VALUES(${key}::uuid,${ref.id}::uuid,${ref.bytes}::bigint,${ref.state === 'READY'},now())`;
      const after = await this.usage(sql, o),
        employeeAfter = privateOwner ? await this.usage(sql, o, privateOwner) : undefined;
      if (
        after.bytes > Math.max(before.byteLimit, before.bytes) ||
        (employeeBefore &&
          employeeAfter &&
          employeeAfter.bytes > Math.max(employeeBefore.byteLimit, employeeBefore.bytes))
      )
        throw new IdentityError('STATE_CONFLICT', {
          fields: [{ field: 'media', code: 'STORAGE_LIMIT' }],
        });
      if (transfer) await this.clearChunks(sql, o, transfer);
      const updated = (await this.find(sql, o, key))!;
      return this.show(sql, updated);
    });
  }
  private async clearChunks(sql: Sql, o: Owner, transfer: string) {
    await sql.$executeRaw`DELETE FROM professional_network.feed_draft_chunk WHERE owner_id=${o.employee}::uuid AND transfer_id=${transfer}::uuid`;
  }
  private async event(sql: Sql, d: DraftRow, kind: string, actor: string | null) {
    await sql.$executeRaw`INSERT INTO professional_network.feed_draft_event(draft_id,version,kind,actor_id) VALUES(${d.id}::uuid,${d.version}::int,${kind},${actor}::uuid) ON CONFLICT DO NOTHING`;
  }
  async act(actor: Actor, key: string, input: z.infer<typeof draftAction>) {
    const o = await this.owner(actor, input.office);
    const result = await this.confirmed(actor, o, async (posts) => {
      const { sql } = posts;
      await this.lock(sql, o);
      const d = await this.find(sql, o, key, true);
      if (!d) deny('NOT_FOUND');
      if (this.terminal(d)) return this.show(sql, d);
      if (d.version !== input.version) deny('STATE_CONFLICT');
      if (!o.permissions?.edit && o.kind === 'office' && d.scope !== 'quarantine') deny();
      if (
        d.scope === 'quarantine' &&
        (!o.permissions?.quarantine || !['transfer', 'delete'].includes(input.action))
      )
        deny();
      if (input.action === 'publish') {
        const b = d.payload;
        if (o.kind === 'office' && !o.permissions?.edit) deny();
        if (
          b.missing.length ||
          !['text', 'poll', 'media', ...b.links.map((link) => link.kind + ':' + link.id)].includes(
            b.primary,
          ) ||
          (b.primary === 'media' && !b.media.length) ||
          (b.primary === 'poll' && !b.poll) ||
          (b.primary === 'text' && !b.text.trim())
        )
          deny('VALIDATION_FAILED');
        const text =
          b.text +
          (b.tags.trim()
            ? (b.text ? '\n\n' : '') +
              b.tags
                .trim()
                .split(/[,\s]+/)
                .map((t) => '#' + t.replace(/^#/, ''))
                .join(' ')
            : '');
        const request = create.safeParse({
          requestId: d.id,
          text,
          visibility: b.audience,
          poll: b.poll ?? undefined,
          media: b.media,
          ...(b.links.length ? { links: b.links } : {}),
          ...(o.kind === 'office' ? { office: o.id } : {}),
        });
        if (!request.success) deny('VALIDATION_FAILED');
        const post = await this.feed.publishIn(posts, o.employee, request.data, {
          comments: b.responses,
          downloads: b.download,
          primary: b.primary,
        });
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET published_id=${post.id}::uuid,payload='{}'::jsonb,version=version+1 WHERE id=${key}::uuid`;
        await sql.$executeRaw`DELETE FROM professional_network.feed_draft_media WHERE draft_id=${key}::uuid`;
        await this.event(sql, { ...d, version: d.version + 1 }, 'publish', o.employee);
        return { state: 'published', id: key, version: d.version + 1, postId: post.id };
      }
      if (input.action === 'delete') {
        if (!input.confirmed) deny('VALIDATION_FAILED');
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET disposition='deleted',payload='{}'::jsonb,version=version+1 WHERE id=${key}::uuid`;
        await sql.$executeRaw`DELETE FROM professional_network.feed_draft_media WHERE draft_id=${key}::uuid`;
      } else if (input.action === 'keep') {
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET expires_at=clock_timestamp()+make_interval(days=>${days}::int),warned_at=NULL,version=version+1 WHERE id=${key}::uuid`;
      } else if (input.action === 'share') {
        if (
          !input.confirmed ||
          !o.permissions?.share ||
          d.scope !== 'private' ||
          d.employee_id !== o.employee
        )
          deny();
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET scope='shared',version=version+1 WHERE id=${key}::uuid`;
      } else {
        if (
          !input.confirmed ||
          !input.employee ||
          d.scope !== 'quarantine' ||
          !o.permissions?.quarantine ||
          !(await this.officePermissions(input.employee, o.id))?.edit
        )
          deny();
        await sql.$executeRaw`UPDATE professional_network.feed_draft SET scope='private',employee_id=${input.employee}::uuid,quarantine_until=NULL,version=version+1 WHERE id=${key}::uuid`;
        const usage = await this.usage(sql, o, input.employee);
        if (usage.count > usage.countLimit || usage.bytes > usage.byteLimit) deny('STATE_CONFLICT');
        const updated = { ...d, version: d.version + 1 };
        await this.event(sql, updated, 'transfer', o.employee);
        return { state: 'transferred', id: key, version: updated.version };
      }
      const updated = (await this.find(sql, o, key))!;
      await this.event(sql, updated, input.action, o.employee);
      return this.show(sql, updated);
    });
    if (result.state === 'published' && !('postId' in result))
      return this.get(actor, key, input.office);
    return result;
  }
  async quarantine(office: string, employee: string) {
    if (!this.office || (await this.office.permissions(employee, office))?.edit) deny();
    return this.repo.transaction(async ({ sql }) => {
      await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'office:' + office},5))`;
      const rows = await sql.$queryRaw<
        DraftRow[]
      >`UPDATE professional_network.feed_draft SET scope='quarantine',updated_at=now(),quarantine_until=least(expires_at,now()+make_interval(days=>${limits.draft.quarantineDays}::int)),version=version+1 WHERE actor_kind='office' AND actor_id=${office}::uuid AND employee_id=${employee}::uuid AND scope='private' AND disposition='active' AND published_id IS NULL AND expires_at>now() RETURNING *`;
      for (const d of rows) await this.event(sql, d, 'quarantine', null);
      return rows.length;
    });
  }
  async sweep() {
    return this.repo.transaction(async ({ sql }) => {
      await sql.$executeRaw`DELETE FROM professional_network.feed_draft_chunk WHERE created_at<=clock_timestamp()-interval '1 hour'`;
      const expired = await sql.$queryRaw<
        DraftRow[]
      >`UPDATE professional_network.feed_draft SET disposition='expired',payload='{}'::jsonb,version=version+1 WHERE id IN (SELECT id FROM professional_network.feed_draft WHERE disposition='active' AND published_id IS NULL AND least(expires_at,coalesce(quarantine_until,expires_at))<=clock_timestamp() ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`;
      for (const d of expired) {
        await sql.$executeRaw`DELETE FROM professional_network.feed_draft_media WHERE draft_id=${d.id}::uuid`;
        await this.event(sql, d, 'expired', null);
      }
      const warned = await sql.$queryRaw<
        DraftRow[]
      >`UPDATE professional_network.feed_draft SET warned_at=clock_timestamp() WHERE id IN (SELECT id FROM professional_network.feed_draft WHERE disposition=${renewable} AND published_id IS NULL AND scope<>'quarantine' AND warned_at IS NULL AND expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+make_interval(days=>${limits.draft.warnDays}::int) ORDER BY expires_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`;
      for (const d of warned) await this.event(sql, d, 'expiration-warning', null);
      return { expired: expired.length, warned: warned.length };
    });
  }
}
