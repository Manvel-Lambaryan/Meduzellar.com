'use client';

import Link from 'next/link';
import { useState } from 'react';
import { toast } from '../../../../components/shell/toast';
import { Button, PageHead } from '../../../../components/shell/ui';
import { can, problem, studio, type Overview as Figures, type StudioError } from '../api';
import { plural } from '../format';
import { Confirm, Notice, Panel, Resource } from '../parts';
import { hrefOf, type SectionId } from '../sections';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

type SeedReport = {
  documents: number;
  answers: number;
  cases: number;
  published: number;
  problems: Array<{ item: string; reason: string }>;
};

function Tile({
  to,
  name,
  value,
  note,
  query = '',
}: {
  to: SectionId;
  name: string;
  value: string | number;
  note: string;
  query?: string;
}) {
  return (
    <li>
      <Link href={hrefOf(to) + query}>
        <span>{name}</span>
        <strong>{value}</strong>
        <span>{note}</span>
      </Link>
    </li>
  );
}

function StarterContent({ onDone }: { onDone: () => void }) {
  const [asking, setAsking] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<SeedReport | null>(null);
  const run = async (publish: boolean) => {
    setBusy(true);
    const result = await studio<SeedReport>('seed', { body: { publish } });
    setBusy(false);
    if (result.ok) {
      setReport(result.data);
      onDone();
    } else toast(problem(result.error as StudioError));
  };
  return (
    <Panel
      title="Starter content"
      text="Documented Meduzellar facts, approved answers and test cases. Items already imported are left as they are."
      actions={
        <>
          <Button disabled={busy} onClick={() => setAsking(false)}>
            Import as drafts
          </Button>
          <Button kind="primary" disabled={busy} onClick={() => setAsking(true)}>
            Import and publish
          </Button>
        </>
      }
    >
      {report ? (
        <Notice tone={report.problems.length ? 'warn' : 'info'}>
          Added {report.documents} articles, {report.answers} answers and {report.cases} test cases;{' '}
          {report.published} published.
          {report.problems.length
            ? ` Not done: ${report.problems.map((p) => `${p.item} (${p.reason})`).join(', ')}.`
            : ''}
        </Notice>
      ) : null}
      <Confirm
        open={asking !== null}
        title={asking ? 'Import and publish?' : 'Import as drafts?'}
        action="Import"
        onClose={() => setAsking(null)}
        onConfirm={() => void run(Boolean(asking))}
      >
        <p>
          {asking
            ? 'Published items are used by the assistant at once. Check the facts first if unsure.'
            : 'Drafts are not used until someone publishes them.'}
        </p>
      </Confirm>
    </Panel>
  );
}

export function Overview() {
  const { role } = useStudio();
  const overview = useLoad<Figures>('overview');
  return (
    <>
      <PageHead title="Overview" text="What the assistant is using right now." />
      <Resource of={overview}>
        {(data) => (
          <>
            {data.model.configured ? null : (
              <Notice tone="warn">
                No Gemini key is configured on the server: the assistant can only give exact
                approved answers. The key is set by the owner in the server’s environment, never
                here.
              </Notice>
            )}
            <ul className={styles.tiles}>
              <Tile
                to="identity"
                name="Assistant"
                value={data.name}
                note={data.release ? `release ${data.release}` : 'built-in settings'}
              />
              <Tile
                to="versions"
                name="Draft changes"
                value={data.draft.changes}
                note={
                  data.draft.status === 'review'
                    ? 'in review'
                    : data.draft.changes
                      ? 'not yet published'
                      : 'same as live'
                }
              />
              <Tile
                to="model"
                name="Model"
                value={data.model.model}
                note={data.model.configured ? `search: ${data.model.embeddingModel}` : 'no key'}
              />
              <Tile
                to="knowledge"
                name="Published documents"
                value={data.knowledge.published}
                note={`${plural(data.knowledge.passages, 'passage')} · ${plural(data.knowledge.drafts, 'draft')}`}
              />
              <Tile
                to="knowledge"
                name="Need reindexing"
                value={data.knowledge.needReindex}
                note="older pipeline or failed"
              />
              <Tile
                to="answers"
                name="Approved answers"
                value={data.answers.published}
                note={plural(data.answers.drafts, 'draft')}
              />
              <Tile to="feedback" name="New feedback" value={data.feedback.new} note="to review" />
              <Tile
                to="playground"
                query="?tab=evaluation"
                name="Evaluation"
                value={
                  data.evaluation.lastRun
                    ? `${data.evaluation.lastRun.passed}/${data.evaluation.lastRun.total}`
                    : '—'
                }
                note={
                  data.evaluation.lastRun
                    ? plural(data.evaluation.lastRun.mandatoryFailed, 'mandatory failure')
                    : `${plural(data.evaluation.cases, 'case')}, not run yet`
                }
              />
            </ul>
          </>
        )}
      </Resource>
      {can(role, 'admin') ? <StarterContent onDone={() => void overview.reload()} /> : null}
    </>
  );
}
