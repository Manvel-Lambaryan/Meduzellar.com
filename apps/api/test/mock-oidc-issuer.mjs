import { Buffer } from 'node:buffer';
import { URL, URLSearchParams } from 'node:url';
import { createHash, createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * Local OpenID Connect issuer for tests (never for production; the API refuses a
 * non-Google issuer when NODE_ENV=production). It signs real RS256 ID tokens, checks
 * the PKCE verifier and the client secret, and lets a test choose the next identity
 * or corrupt one claim to prove the client rejects it.
 */
export async function startMockIssuer({ clientId, clientSecret }) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = randomUUID();
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  const codes = new Map();
  const state = {
    next: {
      sub: 'google-sub-1',
      email: 'person@example.com',
      email_verified: true,
      given_name: 'Ana',
      family_name: 'Lee',
    },
    corrupt: null,
    tokenRequests: 0,
  };

  const b64 = (value) =>
    Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
  function sign(claims) {
    const input = `${b64({ alg: 'RS256', kid, typ: 'JWT' })}.${b64(claims)}`;
    const signature = createSign('RSA-SHA256').update(input).sign(privateKey).toString('base64url');
    return `${input}.${signature}`;
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_post'],
      });
    }
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] });
    if (url.pathname === '/authorize') {
      // Stands in for the person choosing an account: issues a code bound to the PKCE challenge and nonce.
      const p = url.searchParams;
      if (
        p.get('client_id') !== clientId ||
        p.get('code_challenge_method') !== 'S256' ||
        p.get('prompt') !== 'select_account'
      ) {
        return json(400, { error: 'invalid_request' });
      }
      const code = randomUUID();
      codes.set(code, {
        challenge: p.get('code_challenge'),
        nonce: p.get('nonce'),
        redirect: p.get('redirect_uri'),
      });
      const back = new URL(p.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', p.get('state'));
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      state.tokenRequests += 1;
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = new URLSearchParams(raw);
      const grant = codes.get(body.get('code'));
      codes.delete(body.get('code'));
      const verifier = body.get('code_verifier') ?? '';
      if (
        !grant ||
        body.get('client_id') !== clientId ||
        body.get('client_secret') !== clientSecret ||
        body.get('redirect_uri') !== grant.redirect ||
        createHash('sha256').update(verifier).digest('base64url') !== grant.challenge
      ) {
        return json(400, { error: 'invalid_grant' });
      }
      const now = Math.floor(Date.now() / 1000);
      const claims = {
        iss: issuer,
        aud: clientId,
        iat: now,
        exp: now + 300,
        nonce: grant.nonce,
        ...state.next,
      };
      if (state.corrupt === 'nonce') claims.nonce = 'other';
      if (state.corrupt === 'aud') claims.aud = 'someone-else';
      if (state.corrupt === 'iss') claims.iss = 'https://evil.example';
      if (state.corrupt === 'exp') claims.exp = now - 600;
      let idToken = sign(claims);
      if (state.corrupt === 'signature') idToken = `${idToken.slice(0, -4)}AAAA`;
      return json(200, {
        access_token: randomUUID(),
        token_type: 'Bearer',
        expires_in: 300,
        id_token: idToken,
      });
    }
    json(404, { error: 'not_found' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const issuer = `http://127.0.0.1:${server.address().port}`;
  return { issuer, state, close: () => new Promise((resolve) => server.close(resolve)) };
}
