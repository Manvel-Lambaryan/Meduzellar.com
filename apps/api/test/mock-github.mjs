import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { URL, URLSearchParams } from 'node:url';

/**
 * Local stand-in for GitHub's OAuth and REST endpoints (tests only; the API refuses GitHub
 * host overrides in production). It checks the client secret, the redirect URI and the PKCE
 * verifier, issues one-use codes and short tokens, and records revocations. Real GitHub is
 * exercised separately (B-01 record §14).
 */
export async function startMockGitHub({ clientId, clientSecret }) {
  const codes = new Map();
  const tokens = new Map();
  const state = {
    next: { user: { id: 1, login: 'ana', name: 'Ana Lee' }, emails: [] },
    revoked: [],
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, base);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString('utf8');
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/login/oauth/authorize') {
      // Stands in for the person approving the app: a code bound to the PKCE challenge.
      const p = url.searchParams;
      if (p.get('client_id') !== clientId || p.get('code_challenge_method') !== 'S256')
        return json(400, { error: 'bad request' });
      const code = randomUUID();
      codes.set(code, {
        challenge: p.get('code_challenge'),
        redirect: p.get('redirect_uri'),
        identity: state.next,
      });
      const back = new URL(p.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', p.get('state'));
      res.writeHead(302, { location: back.href });
      return res.end();
    }

    if (url.pathname === '/login/oauth/access_token' && req.method === 'POST') {
      const p = new URLSearchParams(raw);
      const grant = codes.get(p.get('code'));
      codes.delete(p.get('code'));
      const verifier = p.get('code_verifier') ?? '';
      if (
        !grant ||
        p.get('client_id') !== clientId ||
        p.get('client_secret') !== clientSecret ||
        p.get('redirect_uri') !== grant.redirect ||
        createHash('sha256').update(verifier).digest('base64url') !== grant.challenge
      ) {
        // GitHub answers token errors with 200 and an error field.
        return json(200, { error: 'bad_verification_code' });
      }
      const token = `gho_${randomUUID().replaceAll('-', '')}`;
      tokens.set(token, grant.identity);
      return json(200, { access_token: token, token_type: 'bearer', scope: 'user:email' });
    }

    const revoke = url.pathname === `/applications/${clientId}/token` && req.method === 'DELETE';
    if (revoke) {
      const expected = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
      if (req.headers.authorization !== expected) return json(401, { message: 'Bad credentials' });
      const { access_token: token } = JSON.parse(raw);
      tokens.delete(token);
      state.revoked.push(token);
      res.writeHead(204);
      return res.end();
    }

    const identity = tokens.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (!identity) return json(401, { message: 'Requires authentication' });
    if (url.pathname === '/user') return json(200, identity.user);
    if (url.pathname === '/user/emails') return json(200, identity.emails);
    return json(404, { message: 'Not Found' });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    state,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
