/**
 * Whether the Home animation already played in this browser session (MA-DEC-023).
 * A single flag in `sessionStorage`: no account, session or authentication data. Storage that
 * is unavailable (private modes, blocked storage) simply means the animation plays.
 */
const key = 'mz:home-animation-played';

export function homeAnimationPlayed(): boolean {
  try {
    return window.sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function rememberHomeAnimation(): void {
  try {
    window.sessionStorage.setItem(key, '1');
  } catch {
    // Not remembered: the animation plays again next time.
  }
}

/** Signing out starts a new session: the next sign-in plays the animation again. */
export function forgetHomeAnimation(): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing stored.
  }
}
