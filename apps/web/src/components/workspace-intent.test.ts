/// <reference lib="dom" />
import { readWorkspaceIntent, saveWorkspaceIntent } from './workspace-intent';

function installWindow(storage: Pick<Storage, 'getItem' | 'setItem'>) {
  Object.assign(globalThis, {
    window: { localStorage: storage, dispatchEvent: jest.fn() },
    Event: class {
      constructor(readonly type: string) {}
    },
  });
}

describe('workspace intent (onboarding preference only)', () => {
  it('stores and reads the choice', () => {
    const values = new Map<string, string>();
    installWindow({
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => void values.set(key, value),
    });
    saveWorkspaceIntent('OFFICE');
    expect(readWorkspaceIntent()).toBe('OFFICE');
  });

  it('keeps the choice for the page session when storage is blocked', () => {
    installWindow({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    saveWorkspaceIntent('USER');
    saveWorkspaceIntent('OFFICE');
    expect(readWorkspaceIntent()).toBe('OFFICE');
  });

  it('ignores values that are not a known preference', () => {
    installWindow({ getItem: () => 'ADMIN', setItem: () => {} });
    saveWorkspaceIntent('USER');
    expect(readWorkspaceIntent()).toBe('USER');
  });
});
