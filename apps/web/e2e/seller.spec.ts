import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, setColorScheme, test } from './fixtures';

const term = (code: string, en: string) => ({ code, labels: { en }, active: true });

const options = {
  details: {
    delivery: [term('download', 'Digital Download')],
    license: [term('commercial', 'Commercial')],
    platforms: [term('web', 'Web')],
    repository: [term('github', 'Available on GitHub')],
    updates: [term('regular', 'Regular Updates')],
    support: [term('standard', 'Standard')],
  },
  types: [term('templates', 'Templates')],
  fields: [term('software', 'Software Development')],
  technologies: [term('react', 'React')],
  currency: 'USD',
  limits: {
    title: 120,
    summary: 200,
    description: 4000,
    fields: 3,
    technologies: 15,
    priceMinor: 10_000_000,
  },
};

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/auth/account', (route) => route.fulfill({ json: {} }));
});

/** A stateful stand-in for the seller API; returns what the page sent. */
async function sellerApi(page: Page) {
  const sent: Array<Record<string, unknown>> = [];
  let product: Record<string, unknown> | null = null;
  await page.route('**/api/v1/marketplace/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/v1/marketplace/', '');
    if (path === 'options') return route.fulfill({ json: options });
    if (request.method() === 'GET' && path === 'seller/products')
      return route.fulfill({ json: { items: product ? [product] : [] } });
    if (request.method() !== 'GET') {
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push(body);
      const version = Number(product?.version ?? 0) + 1;
      product = {
        ...body,
        id: 'p1',
        status: 'DRAFT',
        reviewNote: '',
        images: [],
        package: null,
        currency: 'USD',
        version,
      };
    }
    return route.fulfill({ json: product });
  });
  return sent;
}

test('a seller creates a draft, edits it and finds it in the list', async ({ page }) => {
  const sent = await sellerApi(page);
  await page.goto('/seller');
  await expect(page.getByText('You have no products yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Create your first product' }).click();

  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await expect(page.getByRole('status')).toHaveText('Give the product a name (3+ characters).');
  await expect(page.getByRole('button', { name: 'Save draft to choose files' })).toHaveCount(2);
  await page.getByLabel('Product Title').fill('Sapphire UI kit');
  await page.getByLabel('Category').selectOption('templates');
  await page.getByLabel('Price (USD)').fill('49,5');
  await page.getByRole('checkbox', { name: 'Software Development' }).check();
  await page.getByLabel('License Type').selectOption('commercial');
  await page.getByLabel('Tags (press Enter to add)').fill('ui');
  await page.getByLabel('Tags (press Enter to add)').press('Enter');
  await page.getByRole('button', { name: 'Save as Draft' }).click();
  await page.waitForURL('/seller/products/p1');
  expect(sent[0]).toMatchObject({ priceMinor: 4950, fields: ['software'], type: 'templates' });
  expect(sent[0]?.details).toMatchObject({ license: 'commercial', tags: ['ui'] });

  await page.getByLabel('Product Title').fill('Sapphire UI kit 2');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect(page.getByRole('status')).toHaveText('Draft saved.');
  await page.getByRole('link', { name: 'My Products', exact: true }).click();
  await expect(page.getByRole('link', { name: /Sapphire UI kit 2.*\$49\.50/ })).toBeVisible();
});

test('an account that may not sell is told so and stays on the page', async ({ page }) => {
  await page.route('**/api/v1/marketplace/**', (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN' } } }),
  );
  await page.goto('/seller');
  await expect(page.getByRole('alert').first()).toContainText('personal (User) accounts only');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the draft form is accessible and fits the screen (${scheme})`, async ({ page }, info) => {
    await sellerApi(page);
    await setColorScheme(page, scheme);
    await page.goto('/seller/products/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Add Product' })).toBeVisible();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `.playwright/seller-${info.project.name}-${scheme}.png`,
      fullPage: true,
    });
  });
}

test('the brand wordmark loads', async ({ page }) => {
  await sellerApi(page);
  await page.goto('/seller');
  const logo = page.locator('aside img');
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test('the catalog filters published products and keeps buying closed', async ({ page }) => {
  const item = (id: string, title: string, type: string, forYou: boolean) => ({
    id,
    title,
    type,
    forYou,
    summary: 'Glass components',
    description: 'Buttons and cards.',
    fields: ['software'],
    technologies: ['react'],
    priceMinor: 4900,
    currency: 'USD',
    details: { sellerName: 'EON Space', demoUrl: 'https://demo.example.com' },
    images: [],
    package: null,
    rating: { average: 0, count: 0 },
  });
  const items = [
    item('a', 'Astronaut App', 'templates', true),
    item('b', 'Shop API', 'tools', false),
  ];
  await page.route('**/api/v1/marketplace/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/options'))
      return route.fulfill({
        json: { ...options, types: [...options.types, term('tools', 'Tools')] },
      });
    const check = (id: string, result: string) => ({ id, result, findings: [] });
    const passport = {
      sha256: 'a8f3bf3f5dc2'.padEnd(64, '0'),
      files: 4,
      checkedAt: '2026-12-08T10:00:00.000Z',
      scanner: 'meduzellar-basic-1',
      checks: [
        check('archive', 'passed'),
        check('secrets', 'passed'),
        check('binaries', 'passed'),
        check('commands', 'passed'),
        check('contents', 'notes'),
      ],
      notCovered: ['virus signatures', 'licences', 'running the code'],
    };
    if (path.endsWith('/reviews')) {
      const own = { rating: 4, name: 'Ani', body: 'Clean code.', date: '2026-12-08', mine: true };
      const posted = route.request().method() === 'POST';
      return route.fulfill({
        json: posted ? { average: 4, count: 1, items: [own] } : { average: 0, count: 0, items: [] },
      });
    }
    return route.fulfill({
      json: path.endsWith('/catalog') ? { items } : { ...items[0], package: passport },
    });
  });
  await page.goto('/marketplace');
  await expect(page.getByRole('heading', { name: 'For your field' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add To Cart' }).first()).toBeDisabled();
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `.playwright/catalog-${test.info().project.name}-${scheme}.png`,
      fullPage: true,
    });
  }
  const heart = page.getByRole('button', { name: 'Save Astronaut App' });
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Tools', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Astronaut App' })).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('link', { name: 'Preview Astronaut App' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Astronaut App' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Live Demo/ })).toHaveAttribute(
    'href',
    'https://demo.example.com',
  );
  await page.getByRole('radio', { name: '4 of 5 stars' }).check();
  await page.getByRole('textbox', { name: 'Your review' }).fill('Clean code.');
  await page.getByRole('button', { name: 'Post review' }).click();
  await expect(page.getByText('Your review is saved.')).toBeVisible();
  await expect(page.getByText('4.0 · 1 review').first()).toBeVisible();
  for (const scheme of ['light', 'dark'] as const) {
    await setColorScheme(page, scheme);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({
      path: `.playwright/product-${test.info().project.name}-${scheme}.png`,
      fullPage: true,
    });
  }
});

test('a refused archive shows why and stays unstored', async ({ page }) => {
  await sellerApi(page);
  const product = {
    id: 'p1',
    title: 'Kit',
    type: 'templates',
    summary: '',
    description: '',
    fields: [],
    technologies: [],
    priceMinor: null,
    details: {},
    status: 'DRAFT',
    reviewNote: '',
    images: [],
    package: null,
    currency: 'USD',
    version: 1,
  };
  await page.route('**/api/v1/marketplace/seller/products/p1', (route) =>
    route.fulfill({ json: product }),
  );
  await page.route('**/api/v1/marketplace/seller/products/p1/package', (route) =>
    route.fulfill({
      json: {
        accepted: false,
        passport: {
          sha256: 'a'.repeat(64),
          files: 1,
          checkedAt: '2026-12-08T10:00:00.000Z',
          scanner: 'meduzellar-basic-1',
          checks: [{ id: 'secrets', result: 'failed', findings: ['.env: environment file'] }],
          notCovered: ['virus signatures'],
        },
      },
    }),
  );
  await page.route('**/api/v1/marketplace/seller/products/p1/uploads', (route) =>
    route.fulfill({ json: { mode: 'inline' } }),
  );
  await page.goto('/seller/products/p1');
  await page
    .getByLabel('Code archive (ZIP, up to 50 MB)')
    .setInputFiles({ name: 'kit.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') });
  await expect(page.getByText('.env: environment file')).toBeVisible();
  await expect(page.getByText('the file was not stored')).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
});

test('the top bar shows whether this browser is signed in', async ({ page }) => {
  await sellerApi(page);
  await page.goto('/seller');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
});
