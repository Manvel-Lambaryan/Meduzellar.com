import type { Sql } from './repository.js';
import { deny } from './privacy.js';
import type { Control } from './discovery-contract.js';
import { types } from './discovery-contract.js';
import { fold } from './ranking.js';

export async function lockDiscovery(sql: Sql, owner: string) {
  await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'feed-personal:' + owner},8))`;
}
export async function preferences(sql: Sql, owner: string) {
  return sql.$queryRaw<
    { kind: string; subject: string; weight: number }[]
  >`SELECT kind,subject,weight FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid ORDER BY kind,subject`;
}
export async function settings(sql: Sql, owner: string) {
  const prefs = await preferences(sql, owner);
  const enabled = !prefs.some((p) => p.kind === 'history' && p.subject === 'disabled');
  const history = enabled
    ? await sql.$queryRaw<
        { term: string; created_at: Date }[]
      >`SELECT term,created_at FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid AND created_at>clock_timestamp()-interval '30 days' ORDER BY created_at DESC,term LIMIT 20`
    : [];
  return {
    preferences: prefs.filter((p) => p.kind === 'type' || p.kind === 'topic'),
    enabled,
    history: history.map((r) => ({ term: r.term, at: r.created_at.toISOString() })),
  };
}
export async function updateSettings(
  sql: Sql,
  owner: string,
  c: Exclude<Control, { action: 'feedback' | 'undo' }>,
) {
  if (c.action === 'preference') {
    const subject = fold(c.subject);
    if (!subject || (c.kind === 'type' && !types.some((t) => t === subject)))
      deny('VALIDATION_FAILED');
    if (c.weight === 0)
      await sql.$executeRaw`DELETE FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid AND kind=${c.kind} AND subject=${subject}`;
    else {
      const [limit] = await sql.$queryRaw<
        { n: number; present: boolean }[]
      >`SELECT count(*)::int n,coalesce(bool_or(subject=${subject}),false) AS present FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid AND kind=${c.kind}`;
      if (limit!.n >= 100 && !limit!.present) deny('STATE_CONFLICT');
      await sql.$executeRaw`INSERT INTO professional_network.feed_preference VALUES('person',${owner}::uuid,${c.kind},${subject},${c.weight}::int) ON CONFLICT(actor_kind,actor_id,kind,subject) DO UPDATE SET weight=excluded.weight`;
    }
  } else if (c.action === 'reset') {
    await sql.$executeRaw`DELETE FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid AND (kind IN ('topic','type') OR kind='history' AND subject LIKE 'reset:%')`;
    await sql.$executeRaw`DELETE FROM professional_network.feed_signal WHERE actor_kind='person' AND actor_id=${owner}::uuid`;
    await sql.$executeRaw`DELETE FROM professional_network.feed_feedback WHERE actor_kind='person' AND actor_id=${owner}::uuid AND kind<>'hide'`;
    await sql.$executeRaw`UPDATE professional_network.feed_feedback_receipt SET undone=true WHERE actor_id=${owner}::uuid AND kind<>'hide' AND NOT undone`;
    await sql.$executeRaw`INSERT INTO professional_network.feed_preference VALUES('person',${owner}::uuid,'history','reset:'||(extract(epoch FROM clock_timestamp())*1000)::bigint::text,0)`;
  } else if (c.action === 'history') {
    if (c.enabled)
      await sql.$executeRaw`DELETE FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid AND kind='history' AND subject='disabled'`;
    else {
      await sql.$executeRaw`INSERT INTO professional_network.feed_preference VALUES('person',${owner}::uuid,'history','disabled',0) ON CONFLICT DO NOTHING`;
      await sql.$executeRaw`DELETE FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid`;
    }
  } else if (c.action === 'clear-history') {
    await sql.$executeRaw`DELETE FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid`;
  } else if (c.action === 'forget') {
    await sql.$executeRaw`DELETE FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid AND term=${fold(c.term)}`;
  } else if (c.action === 'search') {
    const term = fold(c.term);
    if (!term || term.length > 200) deny('VALIDATION_FAILED');
    await sql.$executeRaw`INSERT INTO professional_network.feed_search SELECT 'person',${owner}::uuid,${term},clock_timestamp()
   WHERE NOT EXISTS(SELECT 1 FROM professional_network.feed_preference WHERE actor_kind='person' AND actor_id=${owner}::uuid AND kind='history' AND subject='disabled')
   ON CONFLICT(actor_kind,actor_id,term) DO UPDATE SET created_at=excluded.created_at`;
    await sql.$executeRaw`DELETE FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid AND (created_at<=clock_timestamp()-interval '30 days' OR term IN (
   SELECT term FROM professional_network.feed_search WHERE actor_kind='person' AND actor_id=${owner}::uuid ORDER BY created_at DESC,term OFFSET 20))`;
  }
}
type Receipt = {
  post_id: string;
  kind: string;
  previous: string | null;
  applied: boolean;
  live: boolean;
  undone: boolean;
};
export async function feedbackReceipt(sql: Sql, owner: string, request: string) {
  return (
    await sql.$queryRaw<
      Receipt[]
    >`SELECT *,created_at+interval '15 seconds'>clock_timestamp() live FROM professional_network.feed_feedback_receipt WHERE actor_id=${owner}::uuid AND request_id=${request}::uuid`
  )[0];
}
export async function feedback(
  sql: Sql,
  owner: string,
  c: Extract<Control, { action: 'feedback' | 'undo' }>,
) {
  const receipt = await feedbackReceipt(sql, owner, c.request);
  if (c.action === 'undo') {
    if (!receipt) deny('NOT_FOUND');
    if (receipt.undone) return { undone: true };
    if (!receipt.live || !receipt.applied) deny('STATE_CONFLICT');
    const [newer] = await sql.$queryRaw<
      { id: number }[]
    >`SELECT 1 id FROM professional_network.feed_feedback_receipt
    WHERE actor_id=${owner}::uuid AND post_id=${receipt.post_id}::uuid AND applied AND (kind='hide')=(${receipt.kind}='hide') AND created_at>(SELECT created_at FROM professional_network.feed_feedback_receipt WHERE actor_id=${owner}::uuid AND request_id=${c.request}::uuid) LIMIT 1`;
    if (newer) deny('STATE_CONFLICT');
    await sql.$executeRaw`DELETE FROM professional_network.feed_feedback WHERE actor_kind='person' AND actor_id=${owner}::uuid AND post_id=${receipt.post_id}::uuid AND kind=${receipt.kind}`;
    if (receipt.previous)
      await sql.$executeRaw`INSERT INTO professional_network.feed_feedback VALUES(${receipt.post_id}::uuid,'person',${owner}::uuid,${receipt.previous},clock_timestamp()) ON CONFLICT DO NOTHING`;
    await sql.$executeRaw`UPDATE professional_network.feed_feedback_receipt SET undone=true WHERE actor_id=${owner}::uuid AND request_id=${c.request}::uuid`;
    return { undone: true };
  }
  if (receipt) {
    if (receipt.kind !== c.kind || receipt.post_id !== c.post) deny('STATE_CONFLICT');
    return { request: c.request, undo: receipt.applied && receipt.live && !receipt.undone };
  }
  const [old] = await sql.$queryRaw<
    { kind: string }[]
  >`SELECT kind FROM professional_network.feed_feedback WHERE actor_kind='person' AND actor_id=${owner}::uuid AND post_id=${c.post}::uuid AND (kind='hide')=(${c.kind}='hide') ORDER BY created_at DESC LIMIT 1`;
  const changed = old?.kind !== c.kind;
  if (changed) {
    await sql.$executeRaw`DELETE FROM professional_network.feed_feedback WHERE actor_kind='person' AND actor_id=${owner}::uuid AND post_id=${c.post}::uuid AND (kind='hide')=(${c.kind}='hide')`;
    await sql.$executeRaw`INSERT INTO professional_network.feed_feedback VALUES(${c.post}::uuid,'person',${owner}::uuid,${c.kind},clock_timestamp())`;
  }
  await sql.$executeRaw`INSERT INTO professional_network.feed_feedback_receipt(actor_id,request_id,post_id,kind,previous,applied) VALUES(${owner}::uuid,${c.request}::uuid,${c.post}::uuid,${c.kind},${old?.kind ?? null},${changed})`;
  return { request: c.request, undo: changed };
}
