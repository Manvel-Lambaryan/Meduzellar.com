'use client';

/** What happened, from the usage and feedback records. Nothing is estimated except cost. */
import Link from 'next/link';
import { useState } from 'react';
import { usePhone } from '../../../../components/shell/account-menu';
import { BarChart } from '../../../../components/shell/bar-chart';
import { Chips, PageHead } from '../../../../components/shell/ui';
import { languageNames, type Analytics as Report, type Count, type Language } from '../api';
import { axis, buckets, shortDay, type Bucket } from '../format';
import { Panel, Resource, Table } from '../parts';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

const periods = [
  { id: '1', label: 'Today' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
] as const;
type Period = (typeof periods)[number]['id'];

const duration = (ms: number | null) =>
  ms === null ? '—' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const share = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : '—';
const count = (value: number) => value.toLocaleString('en-GB');

function Tile({ name, value, note }: { name: string; value: string; note?: string }) {
  return (
    <li>
      <div>
        <span>{name}</span>
        <strong>{value}</strong>
        {note ? <span>{note}</span> : null}
      </div>
    </li>
  );
}

function Breakdown({
  title,
  rows,
  name = (key) => key,
}: {
  title: string;
  rows: Count[];
  name?: (key: string) => string;
}) {
  return (
    <Panel title={title}>
      <Table
        label={title}
        rows={rows}
        keyOf={(row) => row.key}
        empty="Nothing recorded."
        columns={[
          { name: 'Value', wide: true, cell: (row) => name(row.key) },
          { name: 'Count', cell: (row) => count(row.count) },
        ]}
      />
    </Panel>
  );
}

const sourceNames: Record<string, string> = { model: 'Model', approved: 'Approved answer' };
const kindNames: Record<string, string> = {
  up: 'Good',
  down: 'Not helpful',
  incorrect: 'Incorrect',
  poor: 'Poor quality',
};

function Activity({ report }: { report: Report }) {
  const phone = usePhone();
  const points = buckets(report);
  const weekly = report.days > 31;
  const name = (b: Bucket) =>
    b.from === b.to ? shortDay(b.from) : `${shortDay(b.from)} – ${shortDay(b.to)}`;
  // Dates under every bar would run into each other; the last one always has its date.
  const every = Math.ceil(points.length / (phone ? 4 : 8));
  const { max, step } = axis(Math.max(...points.map((b) => b.requests)));
  const bar = points.length <= 8 ? 24 : points.length <= 14 ? 14 : 8;
  return (
    <Panel title={weekly ? 'Questions per week' : 'Questions per day'}>
      <BarChart
        data={points.map((b, index) => ({
          label: (points.length - 1 - index) % every === 0 ? shortDay(b.from) : '',
          name: name(b),
          value: b.requests,
        }))}
        max={max}
        step={step}
        title={weekly ? 'Questions per week' : 'Questions per day'}
        unit="questions"
        desk={{ left: 40, right: 8, top: 24, height: 170, bottom: 28, bar }}
        phone={{
          left: 35,
          right: 8,
          top: 29,
          height: 130,
          bottom: 29,
          bar: points.length <= 14 ? Math.min(bar, 18) : 5,
        }}
      />
      <details className={styles.asTable}>
        <summary>Show as a table</summary>
        <Table
          label="Questions by date"
          rows={points}
          keyOf={(b) => b.from}
          empty="Nothing recorded."
          columns={[
            { name: weekly ? 'Week' : 'Day', wide: true, cell: name },
            { name: 'Questions', cell: (b) => count(b.requests) },
            { name: 'Failed or blocked', cell: (b) => count(b.failed) },
          ]}
        />
      </details>
    </Panel>
  );
}

export function Analytics() {
  const [period, setPeriod] = useState<Period>('7');
  const report = useLoad<Report>(`analytics?days=${period}`);
  return (
    <>
      <PageHead
        title="Analytics & Usage"
        text="Counts from real requests, without the words of any conversation. Days are in UTC."
      />
      <Chips label="Period" options={periods} value={period} onChange={setPeriod} />
      <Resource of={report}>
        {(data) => {
          const { requests, latencyMs, tokens, retrieval } = data;
          return (
            <>
              {requests.total ? (
                <>
                  <ul className={styles.tiles}>
                    <Tile
                      name="Questions"
                      value={count(requests.total)}
                      note={`${count(requests.succeeded)} answered`}
                    />
                    <Tile
                      name="Answered"
                      value={share(requests.succeeded, requests.total)}
                      note={`${requests.failed} failed · ${requests.limited} over limit · ${requests.blocked} blocked · ${requests.cancelled} stopped`}
                    />
                    <Tile
                      name="Average time"
                      value={duration(latencyMs.average)}
                      note={`95% within ${duration(latencyMs.p95)}`}
                    />
                    <Tile name="First words" value={duration(latencyMs.firstTokenAverage)} />
                    <Tile
                      name="Tokens"
                      value={count(tokens.input + tokens.output)}
                      note={`${count(tokens.input)} in · ${count(tokens.output)} out`}
                    />
                    <Tile
                      name="Estimated cost"
                      value={
                        data.estimatedCostUsd === null
                          ? '—'
                          : `$${data.estimatedCostUsd.toFixed(data.estimatedCostUsd < 1 ? 4 : 2)}`
                      }
                      note={data.estimatedCostUsd === null ? 'no prices set' : 'at the set prices'}
                    />
                    <Tile
                      name="Approved answers"
                      value={share(data.approved, requests.total)}
                      note={`${count(data.approved)} without the model`}
                    />
                    <Tile
                      name="Used the knowledge base"
                      value={share(retrieval.withKnowledge, retrieval.modelRequests)}
                      note={`${count(retrieval.withKnowledge)} of ${count(retrieval.modelRequests)} model answers`}
                    />
                  </ul>
                  {data.estimatedCostUsd === null ? (
                    <p className={styles.muted}>
                      To estimate costs, set token prices in{' '}
                      <Link href="/ai-studio/model">Model Settings</Link>.
                    </p>
                  ) : null}
                  {data.days > 1 ? <Activity report={data} /> : null}
                  <div className={styles.columns}>
                    <Breakdown
                      title="Answered by"
                      rows={data.sources}
                      name={(key) => sourceNames[key] ?? key}
                    />
                    <Breakdown
                      title="Languages"
                      rows={data.languages}
                      name={(key) => languageNames[key as Language] ?? key}
                    />
                    <Breakdown title="Proposed actions" rows={data.tools} />
                    <Breakdown title="Errors" rows={data.errors} />
                  </div>
                  <Panel title="Models">
                    <Table
                      label="Models"
                      rows={data.models}
                      keyOf={(m) => m.key}
                      empty="No model requests."
                      columns={[
                        { name: 'Model', wide: true, cell: (m) => m.key },
                        { name: 'Requests', cell: (m) => count(m.count) },
                        { name: 'Tokens in', cell: (m) => count(m.inputTokens) },
                        { name: 'Tokens out', cell: (m) => count(m.outputTokens) },
                      ]}
                    />
                  </Panel>
                </>
              ) : (
                <Panel>
                  <p className={styles.emptyRow}>No questions in this period.</p>
                </Panel>
              )}
              <div className={styles.columns}>
                <Panel
                  title="Feedback"
                  text={`${data.feedback.open} still open in total (new or being reviewed).`}
                >
                  <Table
                    label="Feedback by kind"
                    rows={data.feedback.byKind}
                    keyOf={(row) => row.key}
                    empty="No feedback in this period."
                    columns={[
                      { name: 'Kind', wide: true, cell: (row) => kindNames[row.key] ?? row.key },
                      { name: 'Count', cell: (row) => count(row.count) },
                    ]}
                  />
                </Panel>
                <Panel title="Playground and evaluation" text="Kept apart from the figures above.">
                  <p className={styles.meta}>
                    {count(data.playground.requests)} requests ·{' '}
                    {count(data.playground.inputTokens)} tokens in ·{' '}
                    {count(data.playground.outputTokens)} out
                  </p>
                </Panel>
              </div>
            </>
          );
        }}
      </Resource>
    </>
  );
}
