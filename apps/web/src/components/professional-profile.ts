/**
 * Same-origin client types for the professional profile API (`/api/v1/network`, B-03a). The
 * server decides who has a profile and keeps it. The browser holds only what was picked on the
 * sign-up form, in this tab, until the account is active.
 */
import { api } from '../app/(auth)/api';

export type OnboardingState = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';

export type OnboardingStatus =
  | { audience: 'INDIVIDUAL'; state: OnboardingState }
  | { audience: 'OFFICE' | 'UNDECIDED'; state: null };

export const network = (path: string) => `/api/v1/network/${path}`;

/** null when the answer is unknown (feature off, offline): callers then change nothing. */
export async function onboardingStatus(): Promise<OnboardingStatus | null> {
  const result = await api<OnboardingStatus>(network('me/onboarding'));
  return result.ok && result.data?.audience ? result.data : null;
}

/** "Not now" for the User/Office question: a convenience on this browser, not a decision. */
const laterKey = 'meduzellar-account-choice-later';

export function choicePostponed(): boolean {
  try {
    return window.localStorage.getItem(laterKey) === '1';
  } catch {
    return false;
  }
}

export function postponeChoice(): void {
  try {
    window.localStorage.setItem(laterKey, '1');
  } catch {
    // Blocked storage: the question simply appears again.
  }
}

export type RegistrationChoice = {
  status: string | null;
  specializations: Array<{ code: string; category: string }>;
};

const choiceKey = 'meduzellar-registration-profile';

export function readRegistrationChoice(): RegistrationChoice | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(choiceKey) ?? 'null');
    return value && Array.isArray(value.specializations) ? value : null;
  } catch {
    return null;
  }
}

export function saveRegistrationChoice(choice: RegistrationChoice): void {
  try {
    window.sessionStorage.setItem(choiceKey, JSON.stringify(choice));
  } catch {
    // Blocked storage: onboarding asks again.
  }
}

/**
 * Stores the sign-up choice on a profile nobody has touched yet. The server validates every
 * code; if it refuses, onboarding simply starts empty.
 */
export async function applyRegistrationChoice(): Promise<void> {
  const choice = readRegistrationChoice();
  if (!choice || (!choice.status && !choice.specializations.length)) return;
  const profile = await api<{ version: number }>(network('me/profile'));
  if (!profile.ok) return;
  const result = await api(network('me/profile'), {
    method: 'PATCH',
    ifMatch: profile.data.version,
    body: {
      status: choice.status,
      categories: [...new Set(choice.specializations.map((item) => item.category))],
      specializations: choice.specializations.map(({ code }) => ({
        code,
        level: null,
        primary: false,
      })),
      step: choice.specializations.length ? 3 : 2,
    },
  });
  if (result.ok) window.sessionStorage.removeItem(choiceKey);
}

/**
 * Where an authenticated, ACTIVE account lands: the Home Page, after sign-in (password,
 * Google or GitHub), after onboarding is completed or skipped, and for an Office account
 * (MA-DEC-023, MA-DEC-032). Never the Coming Soon page.
 */
export const home = '/home';

/**
 * Where the visit that activated an account goes next (MA-DEC-032). A new Individual starts
 * the professional onboarding with the choice made on sign-up (B-03a); every other account,
 * Office included, goes to the Home Page.
 */
export async function destinationAfterActivation(): Promise<string> {
  const status = await onboardingStatus();
  if (status?.audience !== 'INDIVIDUAL' || status.state !== 'NOT_STARTED') return home;
  await applyRegistrationChoice();
  return '/onboarding';
}
