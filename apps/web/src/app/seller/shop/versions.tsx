'use client';

/** Versions (PDF 10.9): what was published, and how the draft differs from the live shop. */
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Button, IconButton, LinkButton, Tag } from '../../../components/shell/ui';
import {
  changesBetween,
  restoreVersion,
  summaryOf,
  type Change,
  type ShopDoc,
} from '../../../demo/shop-studio';
import { StudioFrame, tabHref } from './frame';
import { Miniature, type Mark } from './miniature';
import { draftStatus, type Studio } from './sample-studio';
import styles from './versions.module.css';

/** The blocks of the Home page a list of changes touched. */
const marksOf = (changes: Change[]) =>
  new Map<string, Mark>(
    changes.flatMap((change) =>
      change.block && change.page === 'home' ? [[change.block, change.kind] as const] : [],
    ),
  );

const count = (changes: Change[]) =>
  changes.length
    ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`
    : 'No changes';

function Side({
  studio,
  label,
  doc,
  changes,
  strong,
}: {
  studio: Studio;
  label: string;
  doc: ShopDoc;
  changes?: Change[] | undefined;
  strong?: boolean | undefined;
}) {
  return (
    <figure className={styles.compared} data-strong={strong || undefined}>
      <figcaption>{label}</figcaption>
      <Miniature
        blocks={doc.pages.home}
        products={studio.products}
        marks={changes ? marksOf(changes) : undefined}
      />
    </figure>
  );
}

export function Versions({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const router = useRouter();
  const { versions, draft, savedAt, saved } = studio.state;
  const [picked, setPicked] = useState<'draft' | number>('draft');
  const version = versions.find((entry) => entry.number === picked);
  const live = versions[0]!;
  const next = live.number + 1;

  // Either the draft or an older version, set beside what visitors see now.
  const other = version && version.number !== live.number ? version : undefined;
  const changes = other ? changesBetween(studio.live, other.doc) : studio.changes;
  const title = other
    ? `Version ${other.number} compared with the live shop`
    : 'Draft compared with the live shop';
  const sub = other
    ? `${count(changes)} against what visitors see now`
    : changes.length
      ? `${count(changes)} since the last publish`
      : 'No changes since the last publish';

  const preview = () => router.push('/seller/shop?view=preview');
  const restore = (number: number) => {
    if (!restoreVersion(number)) return;
    setPicked('draft');
    toast(`Version ${number} is now your draft. The live shop has not changed.`);
  };
  const publish = () => {
    studio.publishNow();
    setPicked('draft');
  };
  const publishLabel = `Publish version ${next}`;

  const cards = (
    <ul className={styles.cards} aria-label="Versions">
      <li>
        <button type="button" aria-pressed={picked === 'draft'} onClick={() => setPicked('draft')}>
          <span className={styles.row}>
            <strong>Draft</strong>
            {studio.changes.length ? <Tag tone="warn">Not published</Tag> : null}
          </span>
          <span className={styles.note}>
            {studio.changes.length
              ? `${count(studio.changes)}: ${summaryOf(studio.changes)}`
              : 'Matches the live shop'}
          </span>
          <span className={styles.when}>{saved ? `Saved ${savedAt}` : 'Not saved yet'}</span>
        </button>
      </li>
      {versions.map((entry) => (
        <li key={entry.number}>
          <button
            type="button"
            aria-pressed={picked === entry.number}
            onClick={() => setPicked(entry.number)}
          >
            <span className={styles.row}>
              <strong>Version {entry.number}</strong>
              {entry.number === live.number ? <span className={styles.live}>Live</span> : null}
            </span>
            <span className={styles.note}>{entry.note}</span>
            <span className={styles.when}>Published {entry.at}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  const restoreButton =
    version && (other || studio.changes.length) ? (
      <Button icon="history" onClick={() => restore(version.number)}>
        Restore to draft
      </Button>
    ) : null;

  const list = (
    <section className={styles.changes} aria-labelledby="changes-title">
      <h3 id="changes-title">Changes</h3>
      {changes.length ? (
        <ul>
          {changes.map((change) => (
            <li key={`${change.page}-${change.block}-${change.title}`}>
              <Icon name={change.kind === 'added' ? 'plus' : 'edit'} size={15} />
              <div>
                <strong>{change.title}</strong>
                <p>{change.text}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>The {other ? 'two versions' : 'draft'} and the live shop are the same.</p>
      )}
    </section>
  );

  const compare = (
    <div className={styles.pair}>
      <Side studio={studio} label={`Version ${live.number}, live now`} doc={studio.live} />
      <Side
        studio={studio}
        label={other ? `Version ${other.number}` : 'Draft'}
        doc={other ? other.doc : draft}
        changes={changes}
        strong
      />
    </div>
  );

  return (
    <StudioFrame
      tab="versions"
      name={studio.live.name}
      live={studio.liveLabel}
      status={
        studio.changes.length ? { label: 'Unpublished changes', tone: 'warn' } : draftStatus(studio)
      }
      actions={
        <LinkButton icon="back" href={tabHref('builder')}>
          Back to builder
        </LinkButton>
      }
      phone={{
        title: 'Version history',
        back: tabHref('overview'),
        actions: (
          <IconButton
            icon="eye"
            label="Preview the draft"
            size={20}
            className={styles.phonePreview}
            onClick={preview}
          />
        ),
      }}
      bottom={
        phone ? (
          <div className={styles.bottom}>
            <Button size="lg" onClick={() => router.push(tabHref('builder'))}>
              Back to builder
            </Button>
            {other ? (
              <Button kind="primary" size="lg" onClick={() => restore(other.number)}>
                Restore to draft
              </Button>
            ) : (
              <Button kind="primary" size="lg" disabled={!studio.changes.length} onClick={publish}>
                {publishLabel}
              </Button>
            )}
          </div>
        ) : undefined
      }
      fit="desktop"
    >
      <h1 className={styles.unseen}>Version history</h1>
      <div className={styles.versions}>
        <aside className={styles.history} aria-label="Version history">
          {phone ? null : <h2>Version history</h2>}
          {cards}
          {phone ? null : (
            <p className={styles.hint}>
              Restoring copies a version into your draft. The live shop only changes when you
              publish.
            </p>
          )}
        </aside>

        <section className={styles.main} aria-label={title}>
          <header>
            <div>
              <h2>{title}</h2>
              <p>{sub}</p>
            </div>
            {phone ? null : (
              <div className={styles.buttons}>
                <Button icon="eye" onClick={preview}>
                  Preview
                </Button>
                {restoreButton}
                {other ? null : (
                  <Button
                    kind="primary"
                    icon="publish"
                    disabled={!studio.changes.length}
                    onClick={publish}
                  >
                    {publishLabel}
                  </Button>
                )}
              </div>
            )}
          </header>
          <div className={styles.body}>
            {compare}
            {list}
          </div>
        </section>
      </div>
    </StudioFrame>
  );
}
