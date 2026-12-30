import type { Publication } from './contracts.js';
import type { Sql } from './repository.js';
import { randomUUID } from 'node:crypto';
import { deny, owns, type Context, type Command } from './operations.js';
export async function addPoll(sql: Sql, id: string, poll: NonNullable<Publication['poll']>) {
  await sql.$executeRaw`INSERT INTO professional_network.feed_poll(post_id,question,multiple,days,deadline,locked,version) VALUES(${id}::uuid,${poll.question},${poll.multiple},${poll.days}::int,clock_timestamp()+make_interval(hours=>${poll.days * 24}::int),false,1)`;
  // The deadline is a durable completion source. Recipient routing is private and deferred.
  await sql.$executeRaw`INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,event_key)
 SELECT ${randomUUID()}::uuid,post_id,'poll-deadline',version,deadline,${id + ':deadline'} FROM professional_network.feed_poll WHERE post_id=${id}::uuid`;
  await sql.$executeRaw`INSERT INTO professional_network.feed_option SELECT ${id}::uuid,ord::int,label FROM jsonb_array_elements_text(${JSON.stringify(poll.options)}::jsonb) WITH ORDINALITY AS x(label,ord)`;
}
type PollResult = {
  question: string;
  version: number;
  multiple: boolean;
  deadline: string;
  closed: boolean;
  choices: number[];
  voters: number | null;
  options: { position: number; label: string; votes?: number; percent?: number }[];
};
export async function ballot(
  c: Context,
  cmd?: Extract<Command, { action: 'vote' | 'close' | 'edit-poll' }>,
  resultsOnly = false,
): Promise<PollResult> {
  const {
    sql,
    viewer,
    post: { id },
  } = c;
  const [p] = await sql.$queryRaw<
    {
      question: string;
      version: number;
      multiple: boolean;
      deadline: Date;
      closed: boolean;
      locked: boolean;
    }[]
  >`SELECT question,version,multiple,deadline,locked,closed_at IS NOT NULL OR deadline<=clock_timestamp() AS closed FROM professional_network.feed_poll WHERE post_id=${id}::uuid`;
  if (!p || (resultsOnly && !p.closed)) deny('NOT_FOUND');
  if (cmd) {
    if (!viewer) deny();
    if (cmd.action === 'edit-poll') {
      if (!owns(c)) deny();
      if (p.locked || p.closed || p.version !== cmd.version) deny('STATE_CONFLICT');
      const { question, multiple, days, options } = cmd.poll;
      const changed =
        await sql.$executeRaw`UPDATE professional_network.feed_poll SET question=${question},multiple=${multiple},days=${days}::int,deadline=(SELECT created_at FROM professional_network.feed_post WHERE id=${id}::uuid)+make_interval(hours=>${days * 24}::int),version=version+1
        WHERE post_id=${id}::uuid AND version=${cmd.version}::int AND NOT locked AND closed_at IS NULL AND deadline>clock_timestamp()
        AND (SELECT created_at FROM professional_network.feed_post WHERE id=${id}::uuid)+make_interval(hours=>${days * 24}::int)>clock_timestamp()
        AND NOT EXISTS(SELECT 1 FROM professional_network.feed_vote WHERE post_id=${id}::uuid)`;
      if (!changed) deny('STATE_CONFLICT');
      await sql.$executeRaw`DELETE FROM professional_network.feed_option WHERE post_id=${id}::uuid`;
      await sql.$executeRaw`INSERT INTO professional_network.feed_option SELECT ${id}::uuid,ord::int,label FROM jsonb_array_elements_text(${JSON.stringify(options)}::jsonb) WITH ORDINALITY AS x(label,ord)`;
      await sql.$executeRaw`DELETE FROM professional_network.feed_event WHERE event_key=${id + ':deadline'}`;
      await sql.$executeRaw`INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,event_key)
        SELECT ${randomUUID()}::uuid,post_id,'poll-deadline',version,deadline,${id + ':deadline'} FROM professional_network.feed_poll WHERE post_id=${id}::uuid`;
    } else if (cmd.action === 'close') {
      if (!owns(c)) deny();
      if (!p.closed) {
        const changed =
          await sql.$executeRaw`UPDATE professional_network.feed_poll SET closed_at=date_trunc('milliseconds',clock_timestamp()),version=version+1 WHERE post_id=${id}::uuid AND closed_at IS NULL AND deadline>clock_timestamp()`;
        if (!changed) deny('STATE_CONFLICT');
        await sql.$executeRaw`DELETE FROM professional_network.feed_event WHERE event_key=${id + ':deadline'}`;
        await sql.$executeRaw`INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,event_key) SELECT ${randomUUID()}::uuid,post_id,'poll-closed',version,closed_at,${id + ':closed'} FROM professional_network.feed_poll WHERE post_id=${id}::uuid`;
      }
    } else {
      const picks = cmd.choices;
      if (new Set(picks).size !== picks.length || (!p.multiple && picks.length > 1))
        deny('VALIDATION_FAILED');
      const options = await sql.$queryRaw<
        { position: number }[]
      >`SELECT position FROM professional_network.feed_option WHERE post_id=${id}::uuid`;
      if (picks.some((n) => !options.some((o) => o.position === n))) deny('VALIDATION_FAILED');
      const [accepted] = await sql.$queryRaw<{ at: Date }[]>`
        WITH instant AS MATERIALIZED (SELECT date_trunc('milliseconds',clock_timestamp()) AS at)
        UPDATE professional_network.feed_poll SET locked=locked OR ${!!picks.length},version=version+1
        FROM instant WHERE post_id=${id}::uuid AND closed_at IS NULL AND deadline>instant.at
        RETURNING instant.at`;
      if (!accepted) deny('STATE_CONFLICT');
      await sql.$executeRaw`DELETE FROM professional_network.feed_vote WHERE post_id=${id}::uuid AND actor_kind='person' AND actor_id=${viewer}::uuid`;
      if (picks.length) {
        await sql.$executeRaw`INSERT INTO professional_network.feed_vote VALUES (${id}::uuid,'person',${viewer}::uuid,1,${accepted.at.toISOString()}::timestamptz)`;
        await sql.$executeRaw`INSERT INTO professional_network.feed_selection(post_id,actor_kind,actor_id,position,multiple)
 SELECT ${id}::uuid,'person',${viewer}::uuid,x::int,${p.multiple} FROM jsonb_array_elements_text(${JSON.stringify(picks)}::jsonb) x`;
      }
    }
    return ballot(c);
  }
  const options = await sql.$queryRaw<
    { position: number; label: string; votes: number; mine: boolean }[]
  >`SELECT o.position,o.label,count(s.actor_id)::int votes,coalesce(bool_or(s.actor_kind='person' AND s.actor_id=${viewer}::uuid),false) mine
 FROM professional_network.feed_option o LEFT JOIN professional_network.feed_selection s USING(post_id,position) WHERE o.post_id=${id}::uuid GROUP BY o.position,o.label ORDER BY o.position`;
  const choices = options.filter((o) => o.mine).map((o) => o.position);
  const show = p.closed || owns(c) || choices.length > 0;
  const voters = show
    ? (
        await sql.$queryRaw<
          { n: number }[]
        >`SELECT count(*)::int n FROM professional_network.feed_vote WHERE post_id=${id}::uuid`
      )[0]!.n
    : null;
  return {
    question: p.question,
    version: p.version,
    multiple: p.multiple,
    deadline: p.deadline.toISOString(),
    closed: p.closed,
    choices: resultsOnly ? [] : choices,
    voters,
    options: options.map(({ position, label, votes }) => ({
      position,
      label,
      ...(voters === null
        ? {}
        : { votes, percent: voters ? Math.round((100 * votes) / voters) : 0 }),
    })),
  };
}
