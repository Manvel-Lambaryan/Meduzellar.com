import { createHash } from 'node:crypto';
import { GitHubOAuth, pickVerifiedEmail } from './github.js';
import type { GitHubConfig } from './identity.config.js';

const config: GitHubConfig = {
  clientId: 'Ov23liAbCdEfGhIjKlMn',
  clientSecret: 's'.repeat(40),
  redirectUri: 'http://localhost:3000/api/v1/auth/oauth/github/callback',
  webBase: 'https://github.com',
  apiBase: 'https://api.github.com',
};
const token = 'gho_' + 'a'.repeat(36);

interface Call {
  url: string;
  init: RequestInit;
}

function fakeGitHub(answers: {
  token?: unknown;
  user?: unknown;
  emails?: unknown;
  emailsStatus?: number;
}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  const fetcher = (async (input: URL | string, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === 'https://github.com/login/oauth/access_token')
      return json(
        answers.token ?? { access_token: token, token_type: 'bearer', scope: 'user:email' },
      );
    if (url === 'https://api.github.com/user')
      return json(answers.user ?? { id: 4242, login: 'ana', name: 'Ana Maria Lee' });
    if (url === 'https://api.github.com/user/emails')
      return json(answers.emails ?? [], answers.emailsStatus ?? 200);
    if (url === `https://api.github.com/applications/${config.clientId}/token`)
      return new Response(null, { status: 204 });
    return json({ message: 'Not Found' }, 404);
  }) as typeof fetch;
  return { calls, provider: new GitHubOAuth(config, fetcher) };
}

const checks = { state: 's'.repeat(43), nonce: 'n'.repeat(43), verifier: 'v'.repeat(43) };
const callback = (extra: Record<string, string> = {}) =>
  new URLSearchParams({ code: 'one-time-code', state: checks.state, ...extra });

describe('GitHub OAuth adapter', () => {
  it('asks for user:email only, with PKCE S256, state and the registered callback', async () => {
    const { provider } = fakeGitHub({});
    const url = await provider.authorizationUrl(checks);
    expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      scope: 'user:email',
      state: checks.state,
      code_challenge: createHash('sha256').update(checks.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    const fresh = await provider.randomChecks();
    expect(fresh.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(fresh.verifier).not.toBe(fresh.state);
  });

  it('uses the numeric id as subject and the verified primary email, then revokes the token', async () => {
    const { provider, calls } = fakeGitHub({
      emails: [
        { email: 'old@example.com', primary: false, verified: true },
        { email: 'Ana@Example.com', primary: true, verified: true },
      ],
    });
    const claims = await provider.exchange(callback(), checks);
    expect(claims).toEqual({
      subject: '4242',
      email: 'Ana@Example.com',
      emailVerified: true,
      givenName: 'Ana',
      familyName: 'Maria Lee',
    });
    const exchange = calls[0]!;
    const body = new URLSearchParams(String(exchange.init.body));
    expect(body.get('code_verifier')).toBe(checks.verifier);
    expect(body.get('redirect_uri')).toBe(config.redirectUri);
    expect(exchange.init.redirect).toBe('error');
    const revoke = calls.at(-1)!;
    expect(revoke.init.method).toBe('DELETE');
    expect(JSON.parse(String(revoke.init.body))).toEqual({ access_token: token });
  });

  it('never takes an unverified or noreply address', () => {
    expect(
      pickVerifiedEmail([
        { email: 'claimed@example.com', primary: true, verified: false },
        { email: '1+ana@users.noreply.github.com', primary: false, verified: true },
      ]),
    ).toBeUndefined();
    expect(
      pickVerifiedEmail([
        { email: 'claimed@example.com', primary: true, verified: false },
        { email: 'second@example.com', primary: false, verified: true },
      ]),
    ).toBe('second@example.com');
    expect(pickVerifiedEmail({ message: 'Requires authentication' })).toBeUndefined();
  });

  it('returns no email when the email list cannot be read', async () => {
    const { provider } = fakeGitHub({ emails: { message: 'Forbidden' }, emailsStatus: 403 });
    const claims = await provider.exchange(callback(), checks);
    expect(claims.email).toBeUndefined();
    expect(claims.emailVerified).toBe(false);
  });

  it('refuses a token error, a state mismatch or a user without id, and still revokes', async () => {
    const denied = fakeGitHub({ token: { error: 'bad_verification_code' } });
    await expect(denied.provider.exchange(callback(), checks)).rejects.toThrow('token exchange');
    expect(denied.calls).toHaveLength(1);

    const { provider } = fakeGitHub({});
    await expect(provider.exchange(callback({ state: 'other' }), checks)).rejects.toThrow('state');

    const noId = fakeGitHub({ user: { login: 'ana' } });
    await expect(noId.provider.exchange(callback(), checks)).rejects.toThrow('without id');
    expect(noId.calls.at(-1)!.init.method).toBe('DELETE');
  });
});
