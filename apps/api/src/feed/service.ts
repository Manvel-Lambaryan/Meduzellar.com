import { verifyLinks, readLinked, showLinked } from './linked.js';
import {
  FeedPrivacy,
  canDownload,
  canComment,
  canSeeIdentity,
  publicShare,
  recheckRequestActor,
  type FeedAction,
  type Criteria,
} from './privacy.js';
import {
  Uploads,
  assets,
  publicMedia,
  type StorageRuntime,
  type Asset,
  startUpload,
  uploadAction,
} from './uploads.js';
import type { z } from 'zod';
import { createHash } from 'node:crypto';
import { IdentityError } from '../identity/errors.js';
import type { Actor } from '../identity/actor.js';
import {
  limits,
  personal,
  present,
  decode,
  type AudienceResolver,
  type Change,
  type Publication,
} from './contracts.js';
import { notificationThread } from './notification-thread.js';
import { sharedPostViews, type SharedPost } from './shared-posts.js';
import { discussion } from './discussion.js';
import { repost, reactions } from './engagement.js';
import { ballot, addPoll } from './poll.js';
import {
  deny,
  owns,
  postMentions,
  type Command,
  type Query,
  type Integrations,
  type Context,
} from './operations.js';
import type { FeedRepository, Posts } from './repository.js';

export class FeedService {
  constructor(
    private readonly repository: Pick<FeedRepository, 'transaction'>,
    relationships?: AudienceResolver,
    private readonly ports: Integrations = {},
    private readonly storage?: StorageRuntime,
    private readonly privacy = new FeedPrivacy(relationships),
  ) {}
  async discoveryScope(actor: Actor, recommended = false) {
    const owner = personal(actor);
    const scope = await this.privacy.scope(owner);
    this.privacy.authorize(scope, 'read');
    if (recommended) this.privacy.authorize(scope, 'recommend');
    return { owner, scope };
  }
  async draftAccount(account: string) {
    this.privacy.authorize(await this.privacy.scope(account), 'draft');
  }
  private uploads() {
    if (!this.storage) deny('DEPENDENCY_UNAVAILABLE');
    return new Uploads(this.repository, this.storage);
  }
  async initiate(actor: Actor, input: z.infer<typeof startUpload>) {
    const owner = personal(actor);
    const scope = await this.privacy.scope(owner);
    this.privacy.authorize(scope, 'upload');
    const uploads = this.uploads();
    if (!uploads.supportsMultipart()) deny('DEPENDENCY_UNAVAILABLE');
    const result = await uploads.start(owner, input);
    await this.privacy.recheck(owner, scope, 'upload');
    await recheckRequestActor(actor);
    return result;
  }
  async upload(actor: Actor, key: string, cmd?: z.infer<typeof uploadAction>) {
    const owner = personal(actor);
    const scope = await this.privacy.scope(owner);
    this.privacy.authorize(scope, 'upload');
    if (cmd?.action === 'part') deny('FORBIDDEN');
    const result = await this.uploads().act(owner, key, cmd);
    await this.privacy.recheck(owner, scope, 'upload');
    await recheckRequestActor(actor);
    return result;
  }
  async delivery(
    actor: Actor,
    postId: string,
    assetId: string,
    variant: string,
    commentId?: string,
    download = false,
  ) {
    const viewer = actor.kind === 'anonymous' ? null : personal(actor);
    return this.repository.transaction(async (posts) => {
      const c = await this.context(posts, viewer, postId, false);
      if (download && !canDownload(viewer, c.post)) deny();
      if (commentId) {
        await posts.admitActors(c.scope, [postId]);
        const comment = await discussion(c, { action: 'comment', commentId });
        if (!('images' in comment) || comment.hidden || !comment.images.includes(assetId))
          deny('NOT_FOUND');
      }
      const [asset] = await posts.sql.$queryRaw<
        Asset[]
      >`SELECT m.* FROM professional_network.feed_media m WHERE m.id=${assetId}::uuid AND m.state='READY' AND (${!!commentId}::boolean OR EXISTS(SELECT 1 FROM professional_network.feed_item WHERE post_id=${postId}::uuid AND kind IN ('image','video') AND ref=m.id::text))`;
      if (!asset) deny('NOT_FOUND');
      let selected = asset;
      if (!download && variant === 'cover' && asset.metadata.cover) {
        const [cover] = await posts.sql.$queryRaw<
          Asset[]
        >`SELECT * FROM professional_network.feed_media WHERE id=${asset.metadata.cover}::uuid AND state='READY' AND mime LIKE 'image/%' AND owner_id=${asset.owner_id}::uuid AND owner_kind=${asset.owner_kind}`;
        if (!cover) deny('NOT_FOUND');
        selected = cover;
      }
      const output = selected.outputs?.find(
        (x) => x.variant === (download || variant === 'cover' ? 'master' : variant),
      );
      if (!output) deny('NOT_FOUND');
      const store = this.storage?.store;
      if (!store || !(await store.durable(output.key, output.digest)))
        deny('DEPENDENCY_UNAVAILABLE');
      await this.privacy.recheck(viewer, c.scope, 'read');
      await recheckRequestActor(actor);
      return { store, output };
    });
  }
  async downloads(actor: Actor, postId: string, version: number, enabled: boolean) {
    const viewer = personal(actor);
    return this.repository.transaction(async (posts) => {
      const c = await this.context(posts, viewer, postId, true);
      this.privacy.authorize(c.scope, 'manage');
      if (!owns(c)) deny();
      if (c.post.version !== version) deny('STATE_CONFLICT');
      await posts.sql
        .$executeRaw`UPDATE professional_network.feed_post SET downloads=${enabled},version=version+1,updated_at=clock_timestamp() WHERE id=${postId}::uuid`;
      await posts.record({ ...c.post, version: version + 1 }, 'downloads');
      await this.privacy.recheck(viewer, c.scope, 'read', 'manage');
      await recheckRequestActor(actor);
      return { downloads: enabled, version: version + 1 };
    });
  }
  async mediaList(actor: Actor, postId: string) {
    const viewer = actor.kind === 'anonymous' ? null : personal(actor);
    return this.repository.transaction(async (posts) => {
      const c = await this.context(posts, viewer, postId, false);
      const rows = await posts.sql.$queryRaw<
        Asset[]
      >`SELECT m.* FROM professional_network.feed_item i JOIN professional_network.feed_media m ON m.id::text=i.ref WHERE i.post_id=${postId}::uuid AND i.kind IN ('image','video') AND m.state='READY' ORDER BY i.position`;
      await this.privacy.recheck(viewer, c.scope, 'read');
      await recheckRequestActor(actor);
      return rows.map(publicMedia);
    });
  }
  private async replaceMedia(
    posts: Posts,
    owner: string,
    postId: string,
    keys: string[],
    primary: boolean,
  ) {
    const checked = await assets(posts.sql, this.storage?.store, owner, keys);
    await posts.sql
      .$executeRaw`DELETE FROM professional_network.feed_item WHERE post_id=${postId}::uuid AND kind IN ('image','video')`;
    for (const [position, entry] of checked.entries()) {
      await posts.sql
        .$executeRaw`INSERT INTO professional_network.feed_item(post_id,position,kind,ref,metadata,is_primary)
      SELECT ${postId}::uuid,coalesce((SELECT max(position)+1 FROM professional_network.feed_item WHERE post_id=${postId}::uuid),0),${entry.mime.startsWith('image/') ? 'image' : 'video'},${entry.id},'{}'::jsonb,${primary && position === 0}`;
    }
  }
  private noticeContext(
    posts: Posts,
    post: Context['post'],
    viewer: string | null,
    scope: Context['scope'],
  ): Context {
    const snapshots = new Map<string, Promise<Context['scope'] | null>>();
    return {
      post,
      viewer,
      scope,
      sql: posts.sql,
      ports: this.ports,
      recipientAccess: async (recipient, source, kind) => {
        if (recipient === viewer || recipient === source) return false;
        // The recipient may not have acted in this post yet: judge them by name.
        await posts.admitPeople(scope, [recipient]);
        if (!canSeeIdentity(viewer, scope, recipient, 'person')) return false;
        let pending = snapshots.get(recipient);
        if (!pending) {
          pending = this.notificationScope(recipient);
          snapshots.set(recipient, pending);
        }
        const current = await pending;
        if (current && kind === 'person') await posts.admitPeople(current, [source]);
        return (
          !!current &&
          canSeeIdentity(recipient, current, source, kind) &&
          (await posts.read(recipient, current, post.id, null, 1)).length === 1
        );
      },
    };
  }
  async notificationScope(recipient: string) {
    try {
      const scope = await this.privacy.scope(recipient);
      this.privacy.authorize(scope, 'read');
      return scope;
    } catch (error) {
      if (error instanceof IdentityError) return null;
      throw error;
    }
  }
  private async context(
    posts: Posts,
    viewer: string | null,
    id: string,
    write: boolean,
  ): Promise<Context> {
    const scope = await this.privacy.scope(viewer);
    this.privacy.authorize(scope, 'read');
    if (write)
      await posts.sql
        .$queryRaw`SELECT id FROM professional_network.feed_post WHERE id=${id}::uuid FOR UPDATE`;
    else
      await posts.sql
        .$queryRaw`SELECT id FROM professional_network.feed_post WHERE id=${id}::uuid FOR SHARE`;
    const [post] = await posts.read(viewer, scope, id, null, 1);
    if (!post) deny('NOT_FOUND');
    return this.noticeContext(posts, post, viewer, scope);
  }
  async query(actor: Actor, id: string, q: Query) {
    const viewer = actor.kind === 'anonymous' ? null : personal(actor);
    return this.repository.transaction(async (posts) => {
      const c = await this.context(posts, viewer, id, false);
      await posts.admitActors(c.scope, [id]);
      const result = await this.engagementQuery(c, q);
      await this.privacy.recheck(viewer, c.scope, 'read');
      await recheckRequestActor(actor);
      return result;
    });
  }
  private async engagementQuery(c: Context, q: Query) {
    const { viewer } = c;
    if (q.action === 'notification-thread') {
      if (!viewer) deny('NOT_FOUND');
      return notificationThread(c, q.commentId);
    }
    if (q.action === 'permissions') {
      const signed = viewer !== null,
        owner = owns(c),
        shared = publicShare(c.post);
      const can = (action: FeedAction) => signed && !c.scope.denied?.includes(action);
      return {
        edit: owner && can('manage'),
        delete: owner && can('manage'),
        archive: owner && can('manage'),
        pin: owner && can('manage'),
        react: !owner && can('react'),
        comment: can('comment') && canComment(c.scope, c.post),
        reactors: signed,
        vote: can('vote') && c.post.primary_kind === 'poll',
        repost: !owner && shared && can('repost'),
        thoughts: shared && can('repost'),
        external: shared,
        messenger: c.post.visibility !== 'Only Me' && can('share') && !!c.ports.messenger,
        save: can('save') && !!c.ports.saved,
        download: canDownload(viewer, c.post),
      };
    }
    if (q.action === 'reactors' && !q.commentId) return reactions(c, q);
    if (q.action === 'poll') return ballot(c);
    if (q.action === 'poll-results') {
      if (!viewer) deny('NOT_FOUND');
      return ballot(c, undefined, true);
    }
    if (q.action === 'sharing' && !q.commentId)
      return {
        link: '/network#' + c.post.id,
        external: publicShare(c.post),
        messenger:
          !!viewer &&
          !c.scope.denied?.includes('share') &&
          c.post.visibility !== 'Only Me' &&
          !!this.ports.messenger,
      };
    return discussion(c, q);
  }
  async execute(actor: Actor, id: string, cmd: Command) {
    const viewer = personal(actor);
    return this.repository.transaction(async (posts) => {
      const c = await this.context(posts, viewer, id, true);
      const policies: Record<Command['action'], FeedAction> = {
        reaction: 'react',
        comment: 'comment',
        edit: 'manage',
        delete: 'manage',
        hide: 'manage',
        pins: 'manage',
        permission: 'manage',
        repost: 'repost',
        save: 'save',
        messenger: 'share',
        report: 'report',
        vote: 'vote',
        close: 'manage',
        'edit-poll': 'manage',
        'pin-post': 'manage',
      };
      const action = policies[cmd.action];
      this.privacy.authorize(c.scope, action);
      // These answer with other people's comments and reactions.
      if (['reaction', 'comment', 'edit', 'delete', 'hide', 'pins', 'repost'].includes(cmd.action))
        await posts.admitActors(c.scope, [id]);
      const apply = async () => {
        if (cmd.action === 'reaction' && !cmd.commentId) return reactions(c, cmd);
        if (cmd.action === 'vote' || cmd.action === 'close' || cmd.action === 'edit-poll')
          return ballot(c, cmd);
        if (cmd.action === 'repost') return repost(c, null, cmd.enabled);
        if (cmd.action === 'save') {
          if (!this.ports.saved) deny('DEPENDENCY_UNAVAILABLE');
          return { saved: await this.ports.saved.set(viewer, id, cmd.enabled) };
        }
        if (cmd.action === 'messenger') {
          if (c.post.visibility === 'Only Me') deny();
          if (!this.ports.messenger) deny('DEPENDENCY_UNAVAILABLE');
          if (!(await this.ports.messenger(viewer, id, cmd.recipient))) deny();
          return { eligible: true };
        }
        if (cmd.action === 'pin-post') {
          if (!owns(c)) deny();
          if (c.post.version !== cmd.version) deny('STATE_CONFLICT');
          await posts.sql
            .$executeRaw`UPDATE professional_network.feed_post SET pinned=${cmd.enabled},version=version+1 WHERE id=${id}::uuid`;
          await posts.record({ ...c.post, version: cmd.version + 1 }, 'pin');
          return { version: cmd.version + 1, pinned: cmd.enabled };
        }
        if (cmd.action === 'permission') {
          if (!owns(c)) deny();
          if (c.post.version !== cmd.version) deny('STATE_CONFLICT');
          await posts.sql
            .$executeRaw`UPDATE professional_network.feed_post SET comments=${cmd.mode},version=version+1,updated_at=clock_timestamp() WHERE id=${id}::uuid`;
          await posts.record({ ...c.post, version: cmd.version + 1 }, 'permission');
          return { version: cmd.version + 1, comments: cmd.mode };
        }
        return discussion(
          {
            ...c,
            ports: {
              ...c.ports,
              ...(this.storage
                ? {
                    verifyImages: async (viewer: string, refs: string[]) => {
                      await assets(posts.sql, this.storage?.store, viewer, refs, true);
                      return true;
                    },
                  }
                : {}),
            },
          },
          cmd,
        );
      };
      const result = await apply();
      if (
        cmd.action === 'reaction' &&
        cmd.officeId &&
        (await this.ports.officeReaction?.(viewer, cmd.officeId, id, cmd.commentId ?? null)) !==
          true
      )
        deny('FORBIDDEN');
      await this.privacy.recheck(viewer, c.scope, 'read', action);
      await recheckRequestActor(actor);
      return result;
    });
  }
  async read(
    actor: Actor,
    one: string | null,
    cursor?: string,
    weak = false,
    criteria: Criteria = {},
  ) {
    const viewer = actor.kind === 'anonymous' ? null : personal(actor);
    if (!viewer && (cursor || criteria.search || criteria.stream))
      throw new IdentityError('FORBIDDEN');
    const after = decode(cursor);
    const scope = await this.privacy.scope(viewer);
    this.privacy.authorize(scope, 'read');
    if (criteria.stream === 'projects' && !scope.eligibleProjects) deny('DEPENDENCY_UNAVAILABLE');
    if (criteria.stream === 'for-you') this.privacy.authorize(scope, 'recommend');
    const size = weak ? limits.weakPage : limits.page;
    return this.repository.transaction(async (posts) => {
      const rows = await posts.read(
        viewer,
        scope,
        one,
        after,
        one ? 1 : size + Number(!!viewer),
        undefined,
        criteria,
      );
      if (one && !rows.length) throw new IdentityError('NOT_FOUND');
      const selected = rows.slice(0, size);
      const exposed = [...selected];
      const originals = new Map<string, ReturnType<typeof present>>();
      const wrappers = selected.filter((r) => r.primary_kind === 'thoughts').map((r) => r.id);
      if (wrappers.length) {
        const links = await posts.sql.$queryRaw<
          { wrapper_id: string; post_id: string }[]
        >`SELECT wrapper_id,post_id FROM professional_network.feed_repost WHERE wrapper_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(wrappers)}::jsonb))`;
        const eligible = await posts.read(
          viewer,
          scope,
          null,
          null,
          size,
          links.map((l) => l.post_id),
        );
        for (const link of links) {
          const original = eligible.find((r) => r.id === link.post_id && r.visibility === 'Public');
          if (original) {
            originals.set(link.wrapper_id, present(original));
            exposed.push(original);
          }
        }
      }
      const linked = await showLinked(
        this.ports.linked,
        viewer,
        await readLinked(
          posts.sql,
          selected.map((p) => p.id),
        ),
      );
      const items = selected.map((r) => ({
        ...present(r),
        ...(linked.has(r.id) ? { linked: linked.get(r.id) } : {}),
        ...(r.primary_kind === 'thoughts' ? { original: originals.get(r.id) ?? null } : {}),
      }));
      const last = items.at(-1);
      await posts.assertCurrent(exposed);
      await this.privacy.recheck(
        viewer,
        scope,
        'read',
        ...(criteria.stream === 'for-you' ? (['recommend'] as const) : []),
      );
      await recheckRequestActor(actor);
      const more =
        last && rows.length > size
          ? last.createdAt + '_' + last.id
          : rows.resume
            ? rows.resume.date.toISOString() + '_' + rows.resume.id
            : null;
      return { items, nextCursor: viewer ? more : null };
    });
  }
  /**
   * Whether this person may pass the post on in a private message, as things are now: they
   * can read it, it is active and not "Only Me", and sharing is allowed to them. Sharing
   * gives nobody else any access; each recipient's preview is resolved with their own.
   */
  async shareable(actor: Actor, id: string): Promise<boolean> {
    const viewer = personal(actor);
    try {
      return await this.repository.transaction(async (posts) => {
        const c = await this.context(posts, viewer, id, false);
        this.privacy.authorize(c.scope, 'share');
        if (c.post.state !== 'active' || c.post.visibility === 'Only Me') return false;
        await this.privacy.recheck(viewer, c.scope, 'read', 'share');
        await recheckRequestActor(actor);
        return true;
      });
    } catch (error) {
      if (error instanceof IdentityError && ['NOT_FOUND', 'FORBIDDEN'].includes(error.code))
        return false;
      throw error;
    }
  }
  /** Posts as one viewer may see them inside a message, in the order asked (at most 50). */
  async sharedPosts(actor: Actor, ids: string[]): Promise<SharedPost[]> {
    const viewer = personal(actor);
    const scope = await this.privacy.scope(viewer);
    this.privacy.authorize(scope, 'read');
    return this.repository.transaction(async (posts) => {
      const rows = await posts.read(viewer, scope, null, null, ids.length, ids);
      const views = await sharedPostViews(posts, rows, ids);
      await posts.assertCurrent(rows);
      await this.privacy.recheck(viewer, scope, 'read');
      await recheckRequestActor(actor);
      return views;
    });
  }
  private employee(actor: Actor) {
    if (actor.kind !== 'active') deny();
    return actor.accountId;
  }
  async publish(actor: Actor, input: Publication) {
    const owner = input.office ? this.employee(actor) : personal(actor);
    return this.repository.transaction(async (posts) => {
      const result = await this.publishIn(posts, owner, input);
      await recheckRequestActor(actor);
      return result;
    });
  }
  async publishIn(
    posts: Posts,
    owner: string,
    input: Publication,
    settings?: { comments: string; downloads: boolean; primary: string },
  ) {
    const identity = input.office ? 'office' : 'person';
    const subject = input.office ?? owner;
    if (input.office) {
      if ((await this.ports.officePost?.(owner, input.office, 'publish')) !== true) deny();
      if (input.originalId || input.media?.length) deny('DEPENDENCY_UNAVAILABLE');
    }
    if (
      (identity === 'person' && input.visibility === 'Office Members') ||
      (identity === 'office' && ['Connections', 'Only Me'].includes(input.visibility))
    )
      deny('VALIDATION_FAILED');
    await verifyLinks(this.ports.linked, owner, input.visibility, input.links ?? []);
    const scope = await this.privacy.scope(owner);
    this.privacy.authorize(scope, input.originalId ? 'repost' : 'publish');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.text,
          input.visibility,
          ...(input.poll || input.originalId ? [input.poll, input.originalId] : []),
          ...(input.media?.length ? [input.media] : []),
          ...(input.links?.length ? [input.links] : []),
        ]),
      )
      .digest('hex');

    const original = input.originalId
      ? await this.context(posts, owner, input.originalId, true)
      : null;
    if (original && original.post.visibility !== 'Public') deny();
    const prior = await posts.replay(subject, input.requestId, identity);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new IdentityError('STATE_CONFLICT');
      const row = await posts.owned(subject, prior.post_id, identity);
      if (row.version !== prior.version || row.state !== 'active')
        throw new IdentityError('STATE_CONFLICT');
      await this.privacy.recheck(
        owner,
        original?.scope ?? scope,
        input.originalId ? 'repost' : 'publish',
        ...(original ? (['read'] as const) : []),
      );
      if (input.office && (await this.ports.officePost?.(owner, input.office, 'publish')) !== true)
        deny();
      return present(row);
    }
    const row = await posts.insert(
      subject,
      input.requestId,
      fingerprint,
      input.text,
      input.visibility,
      input.originalId
        ? 'thoughts'
        : settings?.primary === 'media' || settings?.primary === 'text'
          ? settings.primary
          : input.poll
            ? 'poll'
            : input.media?.length
              ? 'media'
              : !input.text && input.links?.length
                ? input.links[0]!.kind
                : 'text',
      identity,
    );
    if (input.media?.length)
      await this.replaceMedia(posts, owner, row.id, input.media, row.primary_kind === 'media');
    for (const link of input.links ?? []) {
      await posts.sql
        .$executeRaw`INSERT INTO professional_network.feed_item(post_id,position,kind,ref,metadata,is_primary)
       SELECT ${row.id}::uuid,coalesce((SELECT max(position)+1 FROM professional_network.feed_item WHERE post_id=${row.id}::uuid),0),${link.kind},${link.id},'{}'::jsonb,false`;
    }
    if (input.poll) await addPoll(posts.sql, row.id, input.poll);
    if (original) await repost(original, row, true);
    await postMentions(this.noticeContext(posts, row, owner, scope), row.body);
    if (settings)
      await posts.sql
        .$executeRaw`UPDATE professional_network.feed_post SET comments=${settings.comments},downloads=${settings.downloads} WHERE id=${row.id}::uuid`;
    if (input.office && (await this.ports.officePost?.(owner, input.office, 'publish')) !== true)
      deny();
    if (input.links?.length)
      await verifyLinks(this.ports.linked, owner, input.visibility, input.links);
    await posts.record(row, 'create', input.office ? owner : undefined);
    if (original) await this.privacy.recheck(owner, original.scope, 'read', 'repost');
    else await this.privacy.recheck(owner, scope, 'publish');
    return present(row);
  }
  async change(actor: Actor, id: string, version: number, change: Change, office?: string) {
    const owner = office ? this.employee(actor) : personal(actor);
    return this.repository.transaction(async (posts) => {
      const result = await this.changeIn(posts, owner, id, version, change, office);
      await recheckRequestActor(actor);
      return result;
    });
  }
  async changeIn(
    posts: Posts,
    owner: string,
    id: string,
    version: number,
    change: Change,
    office?: string,
  ) {
    const scope = await this.privacy.scope(owner);
    this.privacy.authorize(scope, 'manage');
    const row = await posts.owned(office ?? owner, id, office ? 'office' : 'person');
    if (office && (await this.ports.officePost?.(owner, office, change.action, id)) !== true)
      deny();
    if (
      change.action === 'visibility' &&
      (office
        ? ['Connections', 'Only Me'].includes(change.visibility)
        : change.visibility === 'Office Members')
    )
      deny('VALIDATION_FAILED');
    if (row.version !== version) throw new IdentityError('STATE_CONFLICT');
    if (change.action === 'restore') {
      // The UPDATE checks the deadline atomically against PostgreSQL time.
      if (row.state !== 'archived' && row.state !== 'deleted')
        throw new IdentityError('STATE_CONFLICT');
      row.state = 'active';
    } else if (change.action === 'delete' && (row.state === 'archived' || row.state === 'active'))
      row.state = 'deleted';
    else if (row.state !== 'active') throw new IdentityError('STATE_CONFLICT');
    else if (change.action === 'archive') row.state = 'archived';
    else if (change.action === 'edit' && (row.body !== change.text || change.media !== undefined)) {
      if (!change.text && (row.primary_kind === 'text' || row.primary_kind === 'thoughts'))
        deny('VALIDATION_FAILED');
      if (change.media !== undefined) {
        if (office) deny('DEPENDENCY_UNAVAILABLE');
        if (row.primary_kind === 'media' && !change.media.length) deny('VALIDATION_FAILED');
        await this.replaceMedia(posts, owner, row.id, change.media, row.primary_kind === 'media');
      }
      row.body = change.text;
      row.content_version++;
    } else if (change.action === 'visibility' && row.visibility !== change.visibility)
      row.visibility = change.visibility;
    else throw new IdentityError('STATE_CONFLICT');
    if (change.action === 'restore' || change.action === 'visibility') {
      await verifyLinks(
        this.ports.linked,
        owner,
        row.visibility,
        (await readLinked(posts.sql, [id])).map((x) => x.ref),
      );
    }
    const result = await posts.update(row);
    if (change.action === 'edit')
      await postMentions(this.noticeContext(posts, result, owner, scope), result.body, true);
    if (change.action === 'delete')
      await posts.sql.$executeRaw`DELETE FROM professional_network.feed_event
        WHERE (post_id=${id}::uuid AND (recipient_id IS NOT NULL OR kind IN ('poll-deadline','poll-closed')))
        OR (kind='thoughts' AND EXISTS (
          SELECT 1 FROM professional_network.feed_repost r WHERE r.wrapper_id=${id}::uuid
          AND feed_event.event_key=r.post_id::text||'::'||r.actor_id::text||':'||r.wrapper_id::text||':'||feed_event.recipient_id::text
        ))`;
    if (office && (await this.ports.officePost?.(owner, office, change.action, id)) !== true)
      deny();
    await posts.record(result, change.action, office ? owner : undefined);
    await this.privacy.recheck(owner, scope, 'manage');
    return result.state === 'active'
      ? present(result)
      : { id: result.id, state: result.state, version: result.version };
  }
}
