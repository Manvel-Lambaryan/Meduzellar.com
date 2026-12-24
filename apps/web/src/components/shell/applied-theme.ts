import { useSyncExternalStore } from 'react';
import { isTheme, type Theme } from '../theme/theme';

/**
 * The theme the page is painted with right now. The call screen has its own theme provider
 * beside the page's, so a provider's memory of the last choice can lag behind the other.
 */
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

export function useAppliedTheme(fallback: Theme | null): Theme {
  const applied = useSyncExternalStore(
    subscribe,
    () => document.documentElement.dataset.theme,
    () => undefined,
  );
  return isTheme(applied) ? applied : (fallback ?? 'light');
}
