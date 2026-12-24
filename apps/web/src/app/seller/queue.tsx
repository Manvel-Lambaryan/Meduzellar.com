'use client';

/** Seller workspace, the review queue of the seller's own releases (PDF 9.6). */
import { usePhone } from '../../components/shell/account-menu';
import { Icon } from '../../components/shell/icons';
import { LinkButton, PageHead, Tag, cx } from '../../components/shell/ui';
import { sellerStore } from '../../demo/seller';
import { useSellerData, type SellerData } from './data';
import { StateTag, Thumb } from './parts';
import { Gate, SellerFrame } from './workspace';
import styles from './workspace.module.css';

const stages = [
  ['Draft', 'Saved privately'],
  ['Submitted', 'Sent for review'],
  ['Quarantined', 'Files held for scanning'],
  ['Under review', 'A reviewer checks the listing'],
  ['Approved', 'Ready to publish'],
  ['Published', 'Visible to buyers'],
] as const;

/** Points and labels share one calm wave: up at the odd points, down at the even ones. */
function Timeline() {
  const phone = usePhone();
  if (phone)
    return (
      <ol className={styles.vertical} aria-label="Stages of a release">
        <svg viewBox="0 0 8 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M4 0C1 10 7 10 4 20C1 30 7 30 4 40C1 50 7 50 4 60C1 70 7 70 4 80C1 90 7 90 4 100" />
        </svg>
        {stages.map(([name, text]) => (
          <li key={name}>
            <strong>{name}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    );
  return (
    <div className={styles.timeline}>
      <svg viewBox="0 0 500 34" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 7C50 7 50 23 100 23S150 7 200 7S250 23 300 23S350 7 400 7S450 23 500 23" />
      </svg>
      <span className={styles.points} aria-hidden="true">
        {stages.map(([name], index) => (
          <i
            key={name}
            style={{ insetInlineStart: `${index * 20}%`, insetBlockStart: index % 2 ? 23 : 7 }}
          />
        ))}
      </span>
      <ol className={styles.stageList} aria-label="Stages of a release">
        {stages.map(([name, text]) => (
          <li key={name}>
            <strong>{name}</strong>
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Waiting({ data }: { data: SellerData }) {
  const sample = sellerStore.use();
  const submitted = data.sample
    ? [
        ...sample.drafts.filter((draft) => draft.status === 'In review'),
        ...Object.values(sample.releases).filter((draft) => draft.status === 'In review'),
      ].map((draft) => ({
        id: draft.id,
        title: `${draft.name}, v${draft.version}`,
        cover: data.rows.find((row) => row.id === draft.id)?.cover ?? null,
        note: 'Sent for review. This preview does not contact a reviewer.',
        returned: false,
      }))
    : data.rows
        .filter((row) => row.state === 'In review' || row.state === 'Not approved')
        .map((row) => ({
          id: row.id,
          title: row.version ? `${row.title}, v${row.version}` : row.title,
          cover: row.cover,
          note: row.state === 'Not approved' ? `“${row.note}”` : 'A reviewer checks the listing.',
          returned: row.state === 'Not approved',
        }));

  if (!submitted.length)
    return (
      <div className={cx(styles.card, styles.empty, styles.queueEmpty)}>
        <Icon name="check" size={24} />
        <h3>Nothing waiting for review</h3>
        <p>When you submit a release, its progress shows here.</p>
        <LinkButton icon="plus" href="/seller/products/new">
          Create a product
        </LinkButton>
      </div>
    );
  return (
    <ul className={styles.releases} aria-label="Releases in review">
      {submitted.map((item) => (
        <li key={item.id} className={cx(styles.card, styles.release)}>
          <Thumb src={item.cover} />
          <span>
            <span className={styles.title}>{item.title}</span>
            <span className={styles.sub}>{item.note}</span>
          </span>
          <StateTag state={item.returned ? 'Not approved' : 'In review'} />
          {item.returned ? (
            <LinkButton href={`/seller/products/${item.id}`}>Fix and resubmit</LinkButton>
          ) : (
            <LinkButton href={`/seller/products/${item.id}`}>Open</LinkButton>
          )}
        </li>
      ))}
    </ul>
  );
}

function Queue() {
  const data = useSellerData();
  const harbor = data.rows.find((row) => row.id === 'harbor-admin-template');
  return (
    <Gate data={data}>
      <PageHead title="Review queue" text="Track submitted releases from upload to publication." />
      <Timeline />
      <p className={styles.returned}>
        A release can also return as <em>Changes required</em> or be <b>Rejected</b>, always with
        the reviewer’s reason.
      </p>
      <Waiting data={data} />
      <section className={styles.example} aria-labelledby="example">
        <h2 id="example">Example of a returned release</h2>
        <p>Illustrative example to show the state. It is not a real review.</p>
        <div className={cx(styles.card, styles.release)}>
          <Thumb src={harbor?.cover ?? '/brand/app/shop/harbor-cover.webp'} />
          <span>
            <span className={styles.title}>Harbor Admin Template, v1.3.0</span>
            <q>Add the licence file for the bundled icon set, then submit again.</q>
          </span>
          <Tag tone="warn">Changes required</Tag>
          <LinkButton href="/seller/products/harbor-admin-template">Fix and resubmit</LinkButton>
        </div>
      </section>
    </Gate>
  );
}

export function QueuePage() {
  return (
    <SellerFrame section="queue">
      <Queue />
    </SellerFrame>
  );
}
