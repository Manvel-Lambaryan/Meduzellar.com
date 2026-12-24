'use client';

/** The three themes, following the device, and motion. */
import { useAppliedTheme } from '../../components/shell/applied-theme';
import { Icon } from '../../components/shell/icons';
import {
  followDevice,
  reduceMotion,
  useFollowsDevice,
  useReducesMotion,
} from '../../components/shell/preferences';
import { Switch } from '../../components/shell/ui';
import { useTheme, type Theme } from '../../components/theme/theme';
import { PanelHead, Setting } from './panel';
import s from './settings.module.css';

export const themeCards: { id: Theme; name: string; note: string }[] = [
  { id: 'midnight', name: 'Midnight', note: 'Signature' },
  { id: 'light', name: 'Light', note: 'White and blue-grey' },
  { id: 'dark', name: 'Dark', note: 'Graphite' },
];

export function Appearance() {
  const { theme, selectTheme } = useTheme();
  const current = useAppliedTheme(theme);
  const follows = useFollowsDevice();
  const still = useReducesMotion();
  return (
    <>
      <PanelHead
        title="Appearance"
        text="The same Meduzellar in three themes. Your choice applies right away."
      />
      <div className={s.themes} role="group" aria-label="Theme">
        {themeCards.map((card) => (
          <button
            key={card.id}
            type="button"
            className={s.themeCard}
            aria-pressed={current === card.id}
            onClick={(event) => selectTheme(card.id, event.currentTarget)}
          >
            <span className={s.mock} data-mock={card.id} aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              <strong>{card.name}</strong>
              <span>{card.note}</span>
            </span>
            <Icon name="check" size={18} />
          </button>
        ))}
      </div>
      <ul className={`${s.rows} ${s.ruled}`}>
        <Setting
          title="Follow my device theme"
          text="Switches between Light and Midnight with your device."
        >
          <Switch label="Follow my device theme" checked={follows} onChange={followDevice} />
        </Setting>
        <Setting
          title="Reduce motion"
          text="Turns off waves, transitions and the breathing indicators. Your device setting is respected by default."
        >
          <Switch label="Reduce motion" checked={still} onChange={reduceMotion} />
        </Setting>
      </ul>
    </>
  );
}
