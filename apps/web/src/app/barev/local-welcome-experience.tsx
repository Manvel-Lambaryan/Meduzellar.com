'use client';

import { WelcomeExperience } from '../../generated/welcome/welcome-experience';
import styles from './local-welcome-experience.module.css';

export function LocalWelcomeExperience() {
  return (
    <div className={styles.shell}>
      <WelcomeExperience />
    </div>
  );
}
