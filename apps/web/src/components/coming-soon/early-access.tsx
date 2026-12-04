import styles from './early-access.module.css';

/**
 * Early-access registration preview.
 *
 * Registration and launch notifications belong to the Platform Identity and
 * Notifications modules, which are not implemented yet. The form keeps the
 * Coming Soon composition but is disabled and says so, so no personal data
 * is collected and no unavailable capability is presented as operational.
 */
export function EarlyAccess({ className }: { className?: string | undefined }) {
  return (
    <div className={className}>
      <form
        className={styles.form}
        aria-label="Early access"
        aria-describedby="early-access-status"
      >
        <fieldset className={styles.fields} disabled>
          <span className={styles.inputWrap}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <rect x="2.5" y="5" width="19" height="14" rx="2" />
              <path d="m3 7 9 6 9-6m-18 11 6-6m12 6-6-6" />
            </svg>
            <input
              className={styles.email}
              type="email"
              name="email"
              aria-label="Email address"
              autoComplete="off"
              placeholder="Enter your email for early access"
            />
          </span>
          <button className={styles.send} type="button">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3zm5 11h4" />
            </svg>
            Notify Me
          </button>
        </fieldset>
        <p id="early-access-status" className={styles.status}>
          Early-access registration opens soon.
        </p>
      </form>
    </div>
  );
}
