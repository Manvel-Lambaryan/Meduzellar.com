import { checkName } from '../seller/files';
import { Icon } from '../seller/icons';
import { label, type Listing, type Options, type Passport } from '../seller/seller';
import styles from './details.module.css';

export function About({ item, options }: { item: Listing; options: Options }) {
  const groups: [string, string[]][] = [
    ['Built with', item.technologies.map((code) => label(options.technologies, code))],
    ['Tags', item.details.tags ?? []],
  ];
  const { docsUrl } = item.details;
  return (
    <section className={styles.panel}>
      <header className={styles.head}>
        <span className={styles.badge}>
          <Icon name="file" />
        </span>
        <h2>Description</h2>
      </header>
      <p className={styles.text}>{item.description}</p>
      {groups.map(([name, values]) =>
        values.length ? (
          <div key={name} className={styles.group}>
            <h3>{name}</h3>
            <ul className={styles.chips}>
              {values.map((value, index) => (
                <li key={`${value}-${index}`}>{value}</li>
              ))}
            </ul>
          </div>
        ) : null,
      )}
      {/* The API accepts https links only; this is the seller's own site. */}
      {docsUrl ? (
        <a
          className={styles.docs}
          href={docsUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
        >
          <Icon name="file" />
          Documentation (external) ↗
        </a>
      ) : null}
    </section>
  );
}

const marks = { passed: '✓', notes: '!', failed: '✕' };
const words = { passed: 'Passed', notes: 'Notes', failed: 'Failed' };

export function PassportPanel({ passport }: { passport: Passport | null }) {
  const passed = passport?.checks.filter((check) => check.result === 'passed').length;
  return (
    <section className={styles.panel}>
      <header className={styles.head}>
        <span className={styles.badge}>
          <Icon name="list" />
        </span>
        <h2>Product Passport</h2>
        {passport ? (
          <strong className={styles.score}>
            {passed} of {passport.checks.length} checks passed
          </strong>
        ) : null}
      </header>
      {passport ? (
        <>
          <progress
            className={styles.progress}
            aria-label="Checks passed"
            max={passport.checks.length}
            value={passed}
          />
          <ul className={styles.checks}>
            {passport.checks.map((check) => (
              <li key={check.id} data-result={check.result}>
                <span className={styles.mark} aria-hidden="true">
                  {marks[check.result]}
                </span>
                <span>{checkName[check.id] ?? check.id}</span>
                <b>{words[check.result]}</b>
              </li>
            ))}
          </ul>
          <dl className={styles.meta}>
            <div>
              <dt>Checked on</dt>
              <dd>{passport.checkedAt.slice(0, 10)}</dd>
            </div>
            <div>
              <dt>Files</dt>
              <dd>{passport.files}</dd>
            </div>
            <div>
              <dt>Scanner</dt>
              <dd>{passport.scanner}</dd>
            </div>
            <div>
              <dt>SHA-256</dt>
              <dd>{passport.sha256.slice(0, 12)}…</dd>
            </div>
          </dl>
          <p className={styles.warning}>
            <b>Not checked:</b> {passport.notCovered.join(', ')}. These basic checks passed on that
            date. They do not prove the code is safe.
          </p>
        </>
      ) : (
        <p>This product has no Passport.</p>
      )}
    </section>
  );
}
