import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { newToken } from './crypto.js';
import type { GitHubConfig } from './identity.config.js';
import type { OidcChecks, OidcClaims, OidcProvider } from './oidc.js';

type Fetcher = typeof fetch;

/** GitHub asks every API client for a User-Agent; this names the application only. */
const userAgent = 'Meduzellar-Identity';
const timeout = 5000;

/** One entry of `GET /user/emails`. */
interface GitHubEmail {
  readonly email?: unknown;
  readonly primary?: unknown;
  readonly verified?: unknown;
}

function text(value: unknown, max = 100): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;
}

/**
 * The address the account uses: a verified one only (GitHub lets anyone add an unverified
 * address), the primary first, never the `users.noreply.github.com` relay, which cannot
 * receive a Meduzellar code.
 */
export function pickVerifiedEmail(list: unknown): string | undefined {
  if (!Array.isArray(list)) return undefined;
  const usable = (list as GitHubEmail[]).filter(
    (item): item is GitHubEmail & { email: string } =>
      item?.verified === true &&
      typeof item.email === 'string' &&
      item.email.length <= 254 &&
      !/@users\.noreply\.github\.com$/i.test(item.email),
  );
  return (usable.find((item) => item.primary === true) ?? usable[0])?.email;
}

/** GitHub's single `name` field, split for the profile's given and family names. */
function splitName(value: unknown): { givenName?: string; familyName?: string } {
  const name = text(value, 200);
  if (!name) return {};
  const [given, ...rest] = name.split(/\s+/);
  const family = rest.join(' ');
  return {
    ...(given ? { givenName: given.slice(0, 100) } : {}),
    ...(family ? { familyName: family.slice(0, 100) } : {}),
  };
}

/**
 * GitHub sign-in (MA-DEC-020): the OAuth 2.0 web application flow with PKCE (S256) and a
 * one-use `state`, scope `user:email` only. The access token lives for one callback: it reads
 * the numeric user id (the identity key: logins can be renamed) and the verified email list,
 * is then revoked and is never stored.
 */
export class GitHubOAuth implements OidcProvider {
  readonly name = 'github' as const;
  readonly label = 'GitHub';

  constructor(
    private readonly config: GitHubConfig,
    private readonly fetcher: Fetcher = fetch,
  ) {}

  async randomChecks(): Promise<OidcChecks> {
    // 43 URL-safe characters each: within PKCE's 43–128 and the callback's 64-character state limit.
    return { state: newToken(), nonce: newToken(), verifier: newToken() };
  }

  async authorizationUrl(checks: OidcChecks): Promise<URL> {
    const url = new URL('/login/oauth/authorize', this.config.webBase);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      scope: 'user:email',
      state: checks.state,
      code_challenge: createHash('sha256').update(checks.verifier).digest('base64url'),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url;
  }

  async exchange(callbackQuery: URLSearchParams, checks: OidcChecks): Promise<OidcClaims> {
    const code = callbackQuery.get('code');
    // The caller found the transaction by this state; checked again so the adapter stands alone.
    if (callbackQuery.get('state') !== checks.state) throw new Error('state mismatch');
    if (!code || code.length > 512) throw new Error('no authorization code');

    const token = await this.accessToken(code, checks.verifier);
    try {
      // Both reads at once: the person waits on GitHub's page until this callback answers.
      // A failed email read is a missing email, not a failed sign-in: an already linked
      // identity can still sign in, and a new one is told to add a verified address.
      const [user, emails] = await Promise.all([
        this.api('/user', token) as Promise<{ id?: unknown; name?: unknown }>,
        this.api('/user/emails', token).catch(() => null),
      ]);
      if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.id <= 0)
        throw new Error('GitHub user without id');
      const email = pickVerifiedEmail(emails);
      const names = splitName(user.name);
      return {
        subject: String(user.id),
        email,
        emailVerified: Boolean(email),
        givenName: names.givenName,
        familyName: names.familyName,
      };
    } finally {
      // Not awaited: the redirect does not wait for it, and it never throws (best effort).
      void this.revoke(token);
    }
  }

  private async accessToken(code: string, verifier: string): Promise<string> {
    const response = await this.fetcher(new URL('/login/oauth/access_token', this.config.webBase), {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': userAgent,
      },
      body: new URLSearchParams({
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        code,
        redirect_uri: this.config.redirectUri,
        code_verifier: verifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });
    // GitHub answers token errors with 200 and an `error` field.
    const body = (await response.json().catch(() => null)) as {
      access_token?: unknown;
      token_type?: unknown;
      error?: unknown;
    } | null;
    const token = body?.access_token;
    if (
      !response.ok ||
      body?.error ||
      typeof token !== 'string' ||
      !/^[A-Za-z0-9_]{20,255}$/.test(token) ||
      String(body?.token_type).toLowerCase() !== 'bearer'
    ) {
      throw new Error('GitHub token exchange failed');
    }
    return token;
  }

  private async api(path: string, token: string): Promise<unknown> {
    const response = await this.fetcher(new URL(path, this.config.apiBase), {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': userAgent,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error(`GitHub API ${response.status}`);
    return response.json();
  }

  /** Best effort: the token is never stored, and revoking it limits a leak to nothing. */
  private async revoke(token: string): Promise<void> {
    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString(
      'base64',
    );
    try {
      await this.fetcher(
        new URL(
          `/applications/${encodeURIComponent(this.config.clientId)}/token`,
          this.config.apiBase,
        ),
        {
          method: 'DELETE',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/json',
            'User-Agent': userAgent,
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({ access_token: token }),
          redirect: 'error',
          signal: AbortSignal.timeout(timeout),
        },
      );
    } catch {
      // GitHub unreachable: the token was never stored and stops working when the app is revoked.
    }
  }
}
