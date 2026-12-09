import { classify, isActive } from './account-access';

describe('Chat access from the Identity account status', () => {
  it('admits only an ACTIVE account with no requirements', () => {
    expect(classify(200, { state: 'ACTIVE', requirements: [] })).toEqual({ kind: 'active' });
  });

  it.each([
    [{ state: 'PENDING', requirements: ['email_verification'] }],
    [{ state: 'PENDING', requirements: [] }],
    [{ state: 'ACTIVE', requirements: ['consent'] }],
    [{ state: 'LOCKED', requirements: [] }],
    [{ state: 'SUSPENDED', requirements: [] }],
  ])('sends %j back to account completion', (body) => {
    expect(classify(200, body)).toEqual({ kind: 'incomplete' });
  });

  it('treats 401 as signed out and anything unexpected as unavailable (fail closed)', () => {
    expect(classify(401, null)).toEqual({ kind: 'signed-out' });
    expect(classify(503, { error: { code: 'DEPENDENCY_UNAVAILABLE' } })).toEqual({
      kind: 'unavailable',
    });
    expect(classify(200, null)).toEqual({ kind: 'unavailable' });
    expect(classify(200, { state: 'ACTIVE' })).toEqual({ kind: 'unavailable' });
    expect(classify(403, { state: 'ACTIVE', requirements: [] })).toEqual({ kind: 'unavailable' });
  });

  it('uses the same rule the account page uses to move on to Chat', () => {
    expect(isActive('ACTIVE', [])).toBe(true);
    expect(isActive('ACTIVE', ['consent'])).toBe(false);
    expect(isActive('PENDING', [])).toBe(false);
  });
});
