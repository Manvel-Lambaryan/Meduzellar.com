/**
 * The workspace a visitor said they want to set up: an onboarding preference only.
 *
 * It is stored in the browser so it survives navigation and refresh between
 * workspace choice, sign-in and registration. It is never an authorization role,
 * permission or proof of organization membership: the server decides those.
 */
export type WorkspaceIntent = 'USER' | 'OFFICE';

const intentKey = 'meduzellar-workspace-intent';
const intentEvent = 'meduzellar-workspace-intent';

// Used when the browser blocks storage, so a choice still holds for this page session.
let memoryIntent: WorkspaceIntent | null = null;

function isIntent(value: unknown): value is WorkspaceIntent {
  return value === 'USER' || value === 'OFFICE';
}

export function readWorkspaceIntent(): WorkspaceIntent | null {
  try {
    const value = window.localStorage.getItem(intentKey);
    return isIntent(value) ? value : memoryIntent;
  } catch {
    return memoryIntent;
  }
}

export function saveWorkspaceIntent(intent: WorkspaceIntent) {
  memoryIntent = intent;
  try {
    window.localStorage.setItem(intentKey, intent);
  } catch {
    // Without storage the choice is kept in memory for this page session.
  }
  window.dispatchEvent(new Event(intentEvent));
}

export function subscribeToWorkspaceIntent(onChange: () => void) {
  window.addEventListener(intentEvent, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(intentEvent, onChange);
    window.removeEventListener('storage', onChange);
  };
}
