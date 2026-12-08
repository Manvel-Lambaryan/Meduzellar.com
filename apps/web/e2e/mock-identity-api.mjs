import { createServer } from 'node:http';
import process from 'node:process';

/**
 * Stand-in for the Identity API's session check, for the browser suite only.
 *
 * `/chat` checks the session on the server (src/server/session.ts), where Playwright cannot
 * intercept requests, so the test web server points MEDUZELLAR_API_ORIGIN here. The test
 * chooses the answer with an `mdz_e2e` cookie; without it the visitor is signed out. The real
 * API, session cookies and account rules are covered by apps/api's integration tests.
 */
const accounts = {
  active: { status: 200, body: { state: 'ACTIVE', requirements: [] } },
  pending: { status: 200, body: { state: 'PENDING', requirements: ['email_verification'] } },
  consent: { status: 200, body: { state: 'ACTIVE', requirements: ['consent'] } },
  down: { status: 503, body: { error: { code: 'DEPENDENCY_UNAVAILABLE' } } },
};

const port = Number(process.env.MOCK_IDENTITY_PORT ?? 3312);

createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.url === '/health') return send(200, { ok: true });
  if (req.method === 'GET' && req.url === '/api/v1/auth/account') {
    const state = /(?:^|;\s*)mdz_e2e=([a-z]+)/.exec(req.headers.cookie ?? '')?.[1];
    const answer = accounts[state];
    if (!answer) return send(401, { error: { code: 'UNAUTHENTICATED' } });
    return send(answer.status, { accountId: 'e2e', ...answer.body });
  }
  return send(404, { error: { code: 'NOT_FOUND' } });
}).listen(port, '127.0.0.1');
