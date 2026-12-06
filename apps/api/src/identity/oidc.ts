import type { GoogleConfig } from './identity.config.js';

/** Identity claims the platform keeps from a provider; never raw tokens (MA-DEC-017). */
export interface OidcClaims {
  readonly subject: string;
  readonly email: string | undefined;
  readonly emailVerified: boolean;
  readonly givenName: string | undefined;
  readonly familyName: string | undefined;
}

export interface OidcChecks {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
}

export type ProviderName = 'google' | 'github';

/**
 * Port for a sign-in provider: Google (OpenID Connect) and GitHub (OAuth 2.0 with its REST API).
 * `nonce` is used only by OpenID Connect providers.
 */
export interface OidcProvider {
  readonly name: ProviderName;
  /** Name shown to people (emails, messages). */
  readonly label: string;
  /** Fresh PKCE verifier, state and nonce values. */
  randomChecks(): Promise<OidcChecks>;
  authorizationUrl(checks: OidcChecks): Promise<URL>;
  /** Exchanges the callback code and validates the ID token (signature, iss, aud, exp, nonce). */
  exchange(callbackQuery: URLSearchParams, checks: OidcChecks): Promise<OidcClaims>;
}

type OpenIdClient = typeof import('openid-client', { with: { 'resolution-mode': 'import' } });
type Configuration = import('openid-client', {
  with: { 'resolution-mode': 'import' },
}).Configuration;

/**
 * openid-client 6 is ESM-only and the API compiles to CommonJS, so it is loaded with a
 * dynamic import (kept as `import()` by the NodeNext module setting).
 */
const loadOpenId = (): Promise<OpenIdClient> => import('openid-client');

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, 100) : undefined;
}

/** Google OIDC: Authorization Code + PKCE (S256), state, nonce, `prompt=select_account`. */
export class GoogleOidc implements OidcProvider {
  readonly name = 'google' as const;
  readonly label = 'Google';
  private configuration: Promise<Configuration> | undefined;

  constructor(
    private readonly config: GoogleConfig,
    private readonly production: boolean,
  ) {}

  private async client(): Promise<{ lib: OpenIdClient; configuration: Configuration }> {
    const lib = await loadOpenId();
    if (!this.configuration) {
      const issuer = new URL(this.config.issuer);
      // Plain HTTP is only possible for a local test issuer; production pins Google's HTTPS issuer.
      const insecure =
        !this.production &&
        issuer.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(issuer.hostname);
      this.configuration = lib
        .discovery(
          issuer,
          this.config.clientId,
          { redirect_uris: [this.config.redirectUri], response_types: ['code'] },
          lib.ClientSecretPost(this.config.clientSecret),
          {
            // Signature checks on the ID token as well as TLS (contract: signature verified).
            execute: insecure
              ? [lib.allowInsecureRequests, lib.enableNonRepudiationChecks]
              : [lib.enableNonRepudiationChecks],
            timeout: 5,
          },
        )
        .catch((error: unknown) => {
          this.configuration = undefined;
          throw error;
        });
    }
    return { lib, configuration: await this.configuration };
  }

  async randomChecks(): Promise<OidcChecks> {
    const lib = await loadOpenId();
    return {
      state: lib.randomState(),
      nonce: lib.randomNonce(),
      verifier: lib.randomPKCECodeVerifier(),
    };
  }

  async authorizationUrl(checks: OidcChecks): Promise<URL> {
    const { lib, configuration } = await this.client();
    return lib.buildAuthorizationUrl(configuration, {
      redirect_uri: this.config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: checks.state,
      nonce: checks.nonce,
      code_challenge: await lib.calculatePKCECodeChallenge(checks.verifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
  }

  async exchange(callbackQuery: URLSearchParams, checks: OidcChecks): Promise<OidcClaims> {
    const { lib, configuration } = await this.client();
    // The callback URL is rebuilt from the registered redirect URI, never from request headers.
    const callback = new URL(this.config.redirectUri);
    for (const key of [
      'code',
      'state',
      'iss',
      'error',
      'error_description',
      'scope',
      'authuser',
      'prompt',
      'hd',
    ]) {
      const value = callbackQuery.get(key);
      if (value !== null) callback.searchParams.set(key, value);
    }
    const tokens = await lib.authorizationCodeGrant(configuration, callback, {
      pkceCodeVerifier: checks.verifier,
      expectedState: checks.state,
      expectedNonce: checks.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims?.sub) throw new Error('ID token without subject');
    const email = typeof claims.email === 'string' ? claims.email : undefined;
    return {
      subject: claims.sub,
      email,
      emailVerified: Boolean(email) && claims.email_verified === true,
      givenName: text(claims.given_name),
      familyName: text(claims.family_name),
    };
  }
}
