import { allows } from './domain';
import { contentError, fold, renditions, validateMedia, type Draft } from './rules';

type Access = Parameters<typeof allows>[0];
type Asset = {
  id: string;
  kind: 'image' | 'video';
  bytes: number;
  width: number;
  height: number;
  duration: number;
  alt: string;
  status: 'uploading' | 'processing' | 'ready' | 'failed';
  verifiedSizes: number[];
  durable: boolean;
  recoverable: boolean;
  temporary: boolean;
  exclusive: boolean;
};
export function processed(asset: Asset) {
  return (
    !!asset.id &&
    asset.status === 'ready' &&
    asset.durable === true &&
    asset.recoverable === true &&
    !validateMedia(asset.kind, asset.bytes, asset.width, asset.height, asset.duration) &&
    renditions(asset.kind, asset.width, asset.height).every((size) =>
      asset.verifiedSizes.includes(size),
    )
  );
}
// Eligibility only. The persistence layer must verify ownership and commit before cleanup.
export function mayReleaseSource(asset: Asset, committed: boolean) {
  return committed && asset.temporary === true && asset.exclusive === true && processed(asset);
}
type Snapshot = {
  version: number;
  body: Draft;
  media: Asset[];
  pollLocked: boolean;
  created: number;
};
export function editPlan(
  previous: Snapshot,
  version: number,
  body: Draft,
  media: Asset[],
  access: Access,
  allowedReferences: ReadonlySet<string>,
  allowedAssets: ReadonlySet<string>,
  time: number,
) {
  if (
    !allows(access, 'manage') ||
    !allows(access, 'publish') ||
    version !== previous.version ||
    !Number.isFinite(time) ||
    time < previous.created
  )
    throw Error('Unavailable or outdated');
  const old = previous.body;
  if (
    old.primary !== body.primary ||
    old.audience !== body.audience ||
    old.responses !== body.responses ||
    old.download !== body.download
  )
    throw Error('Primary item or settings changed');
  if (
    contentError(body, media.length) ||
    body.links.some((x) => !allowedReferences.has(x.kind + ':' + x.id))
  )
    throw Error('Invalid post or unavailable attachment');
  if (
    media.filter((a) => a.kind === 'image').length > 10 ||
    media.filter((a) => a.kind === 'video').length > 3 ||
    new Set(media.map((m) => m.id)).size !== media.length ||
    media.some((a) => !allowedAssets.has(a.id) || !processed(a) || Array.from(a.alt).length > 500)
  )
    throw Error('Media unavailable');
  const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  if (previous.pollLocked && changed(old.poll, body.poll)) throw Error('Poll locked');
  const attachments = (assets: Asset[]) => assets.map(({ id, alt }) => [id, alt]);
  const categories: string[] = [];
  if (old.text !== body.text) categories.push('Text');
  if (old.tags !== body.tags) categories.push('Hashtags');
  if (changed(old.links, body.links)) categories.push('References');
  if (changed(old.poll, body.poll)) categories.push('Poll');
  if (changed(attachments(previous.media), attachments(media))) categories.push('Media');
  if (!categories.length) throw Error('No changes');
  const words = new Set(fold(body.text).split(/\s+/));
  const before = fold(old.text).split(/\s+/).filter(Boolean);
  const warning =
    categories.includes('References') ||
    categories.includes('Media') ||
    (before.length > 0 && before.filter((w) => !words.has(w)).length > before.length / 2);
  return {
    expectedVersion: version,
    nextVersion: version + 1,
    history: { time, categories },
    invalidateTranslations: true,
    warning,
  };
}
