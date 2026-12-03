import { useId } from 'react';
import styles from './welcome.module.css';

const domains = [
  {
    id: 'marketplace',
    name: 'Marketplace',
    tagline: 'Discover. Create. Sell.',
    description: 'A place for creators to share and sell digital projects, designs and tools.',
  },
  {
    id: 'network',
    name: 'Professional Network',
    tagline: 'Connect. Collaborate. Grow.',
    description:
      'A space for professionals and teams to find each other and explore opportunities.',
  },
  {
    id: 'messenger',
    name: 'Messenger',
    tagline: 'Communicate without barriers.',
    description: 'Conversations with text translation to help collaborators work across languages.',
  },
  {
    id: 'assistant',
    name: 'Meduzellar AI',
    tagline: 'Think smarter. Create more.',
    description: 'A dedicated assistant for asking questions and exploring ideas as you work.',
  },
] as const;

type Domain = (typeof domains)[number]['id'];

function DomainSculpture({
  domain,
  paint,
}: {
  domain: Domain;
  paint: { face: string; edge: string; orb: string };
}) {
  switch (domain) {
    case 'marketplace':
      return (
        <>
          <path
            d="M16 18v-5a7 7 0 0 1 14 0v5"
            stroke={paint.edge}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M16 17v-5a7 7 0 0 1 14 0v5"
            stroke="#c4f5ff"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path d="m12 16 6-3h17l5 4 3 20-6 6H13l-7-5z" fill={paint.edge} />
          <path d="m32 17 3-4 5 4 3 20-6 6-3-5z" fill="#113892" />
          <path
            d="m11 17 21-1 4 21a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z"
            fill={paint.face}
            stroke="#9ce5ff"
            strokeWidth=".8"
          />
          <path
            d="m12 19 18-.8m-17 19h15"
            stroke="#e6fbff"
            strokeOpacity=".78"
            strokeLinecap="round"
          />
          <path d="m21.5 24 4 4-4 4-4-4z" fill="#ddfaff" stroke="#267bd5" strokeWidth=".65" />
        </>
      );
    case 'network':
      return (
        <>
          <path d="m23 15 13 18H12z" stroke={paint.edge} strokeWidth="6" strokeLinejoin="round" />
          <path d="m23 15 13 17H12z" stroke="#83caff" strokeWidth="1.5" strokeLinejoin="round" />
          <circle cx="24.5" cy="15" r="9.5" fill={paint.edge} />
          <circle cx="23" cy="13" r="9" fill={paint.orb} stroke="#b9eaff" strokeWidth=".7" />
          <circle cx="35.5" cy="34.5" r="8.2" fill={paint.edge} />
          <circle cx="34.5" cy="32.5" r="7.5" fill={paint.orb} stroke="#9ddcff" strokeWidth=".7" />
          <circle cx="13.5" cy="35" r="8.2" fill={paint.edge} />
          <circle cx="12" cy="33" r="7.5" fill={paint.orb} stroke="#9ddcff" strokeWidth=".7" />
          <circle cx="23" cy="11.2" r="2.15" fill="#effbff" />
          <path
            d="M19 16.9a4.2 4.2 0 0 1 8 0"
            stroke="#effbff"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <path
            d="M10 32h4m-2-2v4m20 0 4-3"
            stroke="#effbff"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </>
      );
    case 'messenger':
      return (
        <>
          <path
            d="M23 15h11a8 8 0 0 1 8 8v8a7 7 0 0 1-7 7h-1l-1 5-7-5h-3a7 7 0 0 1-7-7v-8a8 8 0 0 1 7-8Z"
            fill={paint.edge}
            stroke="#76b8ef"
            strokeWidth=".7"
          />
          <path
            d="M13 9h19a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8H20l-10 7v-7.5A7 7 0 0 1 5 26v-8a9 9 0 0 1 8-9Z"
            fill={paint.edge}
          />
          <path
            d="M12 6h19a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8H19l-10 7v-7.5A7 7 0 0 1 4 23v-8a9 9 0 0 1 8-9Z"
            fill={paint.face}
            stroke="#a9f6ff"
            strokeWidth=".85"
          />
          <path
            d="M11 10a6 6 0 0 1 4-1h14"
            stroke="#edffff"
            strokeOpacity=".75"
            strokeLinecap="round"
          />
          <path
            d="M14 18h.1m7 0h.1m7 0h.1"
            stroke="#eaffff"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
        </>
      );
    case 'assistant':
      return (
        <>
          <path d="m22 4 6 13 14 5-3 5-10 3-6 14-6-12-13-6 1-5 12-4z" fill={paint.edge} />
          <path
            d="m21 4 5 13 13 5-13 5-5 13-5-13-13-5 13-5z"
            fill={paint.face}
            stroke="#b9eaff"
            strokeWidth=".85"
            strokeLinejoin="round"
          />
          <path d="m21 4 1 17-6-4zM3 22l19-1-6 6z" fill="#eeffff" opacity=".76" />
          <path d="m22 21 17 1-13 5-5 13z" fill="#144299" opacity=".55" />
          <path
            d="m36 4 1.8 4.2L42 10l-4.2 1.8L36 16l-1.8-4.2L30 10l4.2-1.8z"
            fill="#a7ecff"
            stroke="#efffff"
            strokeWidth=".45"
          />
          <path d="m39 30 1.3 3.7L44 35l-3.7 1.3L39 40l-1.3-3.7L34 35l3.7-1.3z" fill="#a4aaff" />
        </>
      );
  }
}

export function DomainIcon({ domain, compact = false }: { domain: Domain; compact?: boolean }) {
  const id = useId();
  const paint = { face: `url(#${id}-face)`, edge: `url(#${id}-edge)`, orb: `url(#${id}-orb)` };

  return (
    <span
      className={styles.domainIcon}
      data-domain={domain}
      data-compact={compact}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" fill="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-face`} x1="0%" y1="0%" x2="85%" y2="100%">
            <stop stopColor="#ebffff" />
            <stop offset=".28" stopColor="var(--sculpture-highlight)" />
            <stop offset=".59" stopColor="var(--sculpture-color)" />
            <stop offset="1" stopColor="#143caa" />
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop stopColor="var(--sculpture-color)" />
            <stop offset="1" stopColor="#0b205e" />
          </linearGradient>
          <radialGradient id={`${id}-orb`} cx="32%" cy="22%" r="84%">
            <stop stopColor="#d8faff" />
            <stop offset=".45" stopColor="var(--sculpture-color)" />
            <stop offset="1" stopColor="#112b8b" />
          </radialGradient>
        </defs>
        <DomainSculpture domain={domain} paint={paint} />
      </svg>
    </span>
  );
}

export function EcosystemSection() {
  return (
    <section
      id="platform"
      className={styles.platform}
      aria-labelledby="platform-title"
      tabIndex={-1}
    >
      <div className={styles.overview}>
        <header className={styles.ecosystemIntro}>
          <p className={styles.ecosystemEyebrow}>One connected ecosystem</p>
          <h2 id="platform-title">
            The Meduzellar <span>Ecosystem</span>
          </h2>
          <p className={styles.ecosystemLead}>
            Four interconnected experiences. One intelligent platform.
          </p>
        </header>
        <ul id="features" className={styles.domains}>
          {domains.map(({ id, name, tagline, description }) => (
            <li id={id} key={id} data-domain={id} className={styles.domain} tabIndex={-1}>
              <DomainIcon domain={id} />
              <h3>{name}</h3>
              <p className={styles.domainTagline}>{tagline}</p>
              <p className={styles.domainDescription}>{description}</p>
              <span className={styles.domainStatus}>In development</span>
            </li>
          ))}
        </ul>
        <div className={styles.ecosystemConnection} aria-hidden="true">
          <span />
        </div>
      </div>
    </section>
  );
}
