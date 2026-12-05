import { accountRoutes, expect, mockApi, pendingAccount, routes, test } from './fixtures';

for (const route of routes) {
  test.describe(`${route.path}`, () => {
    test('responds with the expected status, heading and robots directive', async ({ page }) => {
      const response = await page.goto(route.path);
      expect(response?.status()).toBe(route.status);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(route.heading);
      const robots = await page
        .locator('meta[name="robots"]')
        .evaluateAll((metas) => metas.map((meta) => meta.getAttribute('content') ?? ''));
      expect(robots).toContain(route.robots);
      if (route.robots.startsWith('noindex')) {
        expect(robots.every((value) => value.includes('noindex'))).toBe(true);
      }
    });

    test('sends a nonce CSP and baseline security headers', async ({ page }) => {
      const response = await page.goto(route.path);
      const headers = response?.headers() ?? {};
      const csp = headers['content-security-policy'] ?? '';
      expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
      expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("object-src 'none'");
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['permissions-policy']).toContain('camera=()');
      expect(headers['strict-transport-security']).toContain('max-age=');

      const scripts = await page
        .locator('script')
        .evaluateAll((elements) => elements.map((element) => (element as HTMLScriptElement).nonce));
      expect(scripts.length).toBeGreaterThan(0);
      expect(scripts.every(Boolean), 'every script carries the request nonce').toBe(true);
    });
  });
}

for (const route of accountRoutes) {
  test(`${route.path} responds with its heading, noindex and the nonce CSP`, async ({ page }) => {
    await mockApi(page, { 'GET account': { json: pendingAccount } });
    const response = await page.goto(route.path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(route.heading);
    const robots = await page.locator('meta[name="robots"]').getAttribute('content');
    expect(robots).toContain('noindex');
    expect(response?.headers()['content-security-policy']).toMatch(
      /'nonce-[^']+' 'strict-dynamic'/,
    );
  });
}

test('artwork is served with a sandboxed policy', async ({ request }) => {
  const response = await request.get('/brand/welcome/favicon.svg');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-security-policy']).toContain('sandbox');
});
