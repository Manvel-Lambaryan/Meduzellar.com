'use client';

/** The meeting that is happening now. */
import { Wave } from '../../../components/calls/stage/parts';
import { LinkButton } from '../../../components/shell/ui';
import { liveMeeting } from '../../../demo/call-data';
import styles from './calls.module.css';

export function LiveCard({
  compact,
  short,
  onDetails,
}: {
  compact?: boolean | undefined;
  /** The phone Meetings card says less than the desktop one. */
  short?: boolean | undefined;
  onDetails?: (() => void) | undefined;
}) {
  return (
    <section
      className={styles.live}
      data-compact={compact || undefined}
      aria-label={liveMeeting.title}
    >
      <Wave bars={compact || short ? 3 : 4} />
      <div>
        <h2>{liveMeeting.title}</h2>
        <p>
          {compact
            ? 'Happening now, 3 people'
            : short
              ? 'Happening now, started 20 minutes ago, 3 people'
              : 'Happening now, started 20 minutes ago, 3 people in the call'}
        </p>
      </div>
      {onDetails ? (
        <button type="button" className={styles.detailsLink} onClick={onDetails}>
          Details
        </button>
      ) : null}
      <LinkButton kind="primary" size="lg" href={`/calls/join?meeting=${liveMeeting.id}`}>
        Join
      </LinkButton>
    </section>
  );
}
