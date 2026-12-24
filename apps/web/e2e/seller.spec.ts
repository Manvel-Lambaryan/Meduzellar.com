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

// The approved seller screens (MA-DEC-041) replace the single form with a four-step wizard.
test('a seller creates a draft, edits it and finds it in the list', async ({ page }, info) => {
  const sent = await sellerApi(page);
  const save = () => page.getByRole('button', { name: 'Save draft', exact: true }).click();
  // Desktop lists the steps in a side rail; phones number short names across the top.
  const step = (name: string | RegExp) =>
    page.getByRole('button', { name }).locator('visible=true').click();
  const phone = info.project.name.includes('mobile');
  await page.goto('/seller');
  await expect(page.getByText('You have no products yet.').first()).toBeVisible();
  await page.getByRole('link', { name: 'Create your first product' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'New product' })).toBeVisible();

  await save();
  // The app frame keeps its own, empty status region for toasts.
  const said = page.getByRole('status').filter({ hasText: /./ });
  await expect(said).toHaveText('Give the product a name (3+ characters).');
  await step(phone ? /^2 Files$/ : 'Files and media');
  await expect(page.getByRole('button', { name: 'Save draft to choose files' })).toHaveCount(2);
  await step(phone ? /^1 Details$/ : 'Details');
  await page.getByLabel('Product name').fill('Sapphire UI kit');
  await page.getByLabel('Category').selectOption('templates');
  await page.getByRole('checkbox', { name: 'Software Development' }).check();
  await page.getByLabel('Tags (press Enter to add)').fill('ui');
  await page.getByLabel('Tags (press Enter to add)').press('Enter');
  await step(phone ? /^3 Licence$/ : 'Price and licence');
  await page.getByLabel('Price (USD)').fill('49,5');
  await page.getByLabel('Licence').selectOption('commercial');
  await save();
  await page.waitForURL(/\/seller\/products\/p1(\?step=\d)?$/);
  expect(sent[0]).toMatchObject({ priceMinor: 4950, fields: ['software'], type: 'templates' });
  expect(sent[0]?.details).toMatchObject({ license: 'commercial', tags: ['ui'] });

  await step(phone ? /^1 Details$/ : 'Details');
  await page.getByLabel('Product name').fill('Sapphire UI kit 2');
  await save();
  await expect(said).toHaveText('Draft saved.');
  // The phone editor is a focused screen: it goes back to the list. Desktop keeps the menu.
  if (phone) await page.getByRole('link', { name: 'Back', exact: true }).click();
  else {
    await page.getByRole('button', { name: 'Account' }).click();
    await page
      .getByTestId('account-menu')
      .getByRole('link', { name: /^My Products/ })
      .click();
  }
  const row = page.getByRole('listitem').filter({ hasText: 'Sapphire UI kit 2' });
  await expect(row).toContainText('$49.50');
});

test('an account that may not sell is told so and stays on the page', async ({ page }) => {
  await page.route('**/api/v1/marketplace/**', (route) =>
    route.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN' } } }),
  );
  await page.goto('/seller');
  await expect(page.getByRole('alert').first()).toContainText('personal (User) accounts only');
});

for (const scheme of ['light', 'dark', 'midnight'] as const) {
  test(`the draft form is accessible and fits the screen (${scheme})`, async ({ page }, info) => {
    await sellerApi(page);
    await setColorScheme(page, scheme);
    await page.goto('/seller/products/new');
    await expect(page.getByRole('heading', { level: 1, name: 'New product' })).toBeVisible();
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
  const logo = page.locator('header img').first();
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test('the catalog filters published products and keeps buying closed', async ({ page }) => {
  // Headless Chromium draws WebGL in software, which starves this test; the hero's plain picture is what it checks.
  await page.emulateMedia({ reducedMotion: 'reduce' });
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
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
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
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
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
  await page.goto('/seller/products/p1?step=2');
  await page
    .getByLabel('Code archive (ZIP, up to 50 MB)')
    .setInputFiles({ name: 'kit.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') });
  await expect(page.getByText('.env: environment file')).toBeVisible();
  await expect(page.getByText('the file was not stored')).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
});

test('the top bar shows whether this browser is signed in', async ({ page }, info) => {
  await sellerApi(page);
  await page.goto('/seller');
  if (info.project.name.includes('mobile'))
    await page
      .getByRole('navigation', { name: 'Main' })
      .last()
      .getByRole('button', { name: 'Menu' })
      .click();
  else await page.getByRole('button', { name: 'Account' }).click();
  await expect(
    page.getByTestId('account-menu').getByRole('button', { name: 'Sign Out' }),
  ).toBeVisible();
});

test('a seller opens a shop and visitors see its products', async ({ page }) => {
  const themes = [term('ocean', 'Ocean'), term('sunset', 'Sunset'), term('forest', 'Forest')];
  const limits = {
    name: 60,
    tagline: 140,
    about: 1000,
    slug: 32,
    bannerTitle: 80,
    bannerText: 200,
    highlights: 4,
    highlightTitle: 32,
    highlightText: 70,
    featuredTitle: 40,
    promoTitle: 60,
    promoText: 120,
    promoButton: 24,
  };
  const layouts = [term('classic', 'Classic'), term('storefront', 'Storefront')];
  const front = {
    categories: true,
    featured: true,
    featuredTitle: 'Featured products',
    highlights: [],
    promo: { enabled: false, title: '', text: '', button: '' },
  };
  const bannerStyles = [
    term('aurora', 'Aurora'),
    term('waves', 'Waves'),
    term('grid', 'Geometric'),
    term('minimal', 'Minimal'),
  ];
  const cardStyles = [
    term('classic', 'Classic'),
    term('overlay', 'Overlay'),
    term('list', 'List'),
    term('outline', 'Outline'),
  ];
  let shop: Record<string, unknown> | null = null;
  const sent: unknown[] = [];
  const listed = {
    id: 'a',
    title: 'Astronaut App',
    type: 'templates',
    forYou: false,
    summary: 'Glass components',
    description: 'Buttons and cards.',
    fields: ['software'],
    technologies: ['react'],
    priceMinor: 4900,
    currency: 'USD',
    details: { sellerName: 'Glass Labs' },
    images: [],
    package: null,
    rating: { average: 0, count: 0 },
  };
  await page.route('**/api/v1/marketplace/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/options')) {
      return route.fulfill({
        json: {
          ...options,
          shop: {
            themes,
            bannerStyles,
            cardStyles,
            layouts,
            highlightIcons: ['box', 'bag'],
            limits,
          },
        },
      });
    }
    if (path.endsWith('/seller/products')) return route.fulfill({ json: { items: [] } });
    if (path.endsWith('/seller/shop/banner')) {
      sent.push({ method: request.method(), banner: Boolean(request.postDataJSON()?.data) });
      shop = { ...shop, bannerImage: 'b'.repeat(64), version: Number(shop?.version) + 1 };
      return route.fulfill({ status: 201, json: shop });
    }
    if (path.endsWith('/seller/shop')) {
      if (request.method() === 'GET') return route.fulfill({ json: { shop } });
      const body = request.postDataJSON() as Record<string, unknown>;
      sent.push({ method: request.method(), body });
      const version = shop ? Number(shop.version) + 1 : 1;
      shop = {
        tagline: '',
        about: '',
        theme: 'ocean',
        bannerStyle: 'aurora',
        cardStyle: 'classic',
        bannerTitle: '',
        bannerText: '',
        layout: 'classic',
        storefront: front,
        bannerImage: null,
        published: false,
        ...shop,
        ...body,
        version,
      };
      return route.fulfill({ status: request.method() === 'POST' ? 201 : 200, json: shop });
    }
    if (path.endsWith('/shops/glass-labs')) {
      return route.fulfill({
        json: {
          shop: {
            slug: 'glass-labs',
            name: 'Glass Labs',
            tagline: 'UI kits',
            about: 'We make interfaces.',
            theme: 'sunset',
            bannerStyle: 'waves',
            cardStyle: 'overlay',
            bannerTitle: 'Glass interfaces',
            bannerText: 'Made to be seen through.',
            layout: 'storefront',
            storefront: {
              ...front,
              highlights: [{ icon: 'box', title: 'Fast delivery', text: 'Within a day' }],
              promo: { enabled: true, title: 'Spring drop', text: 'Fresh work', button: 'See it' },
            },
            bannerImage: null,
          },
          items: [listed],
        },
      });
    }
    return route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });

  await page.goto('/seller/shop');
  await expect(page.getByRole('heading', { level: 1, name: 'Your shop' }).first()).toBeVisible();
  const name = page.getByLabel('Shop name');
  const address = page.getByLabel('Shop address');
  await name.fill('Glass Labs');
  // The address is tidied as it is typed: lowercase, hyphens, no spaces or symbols.
  await address.fill('Glass Labs!');
  await expect(address).toHaveValue('glass-labs-');
  await page.getByRole('button', { name: 'Create Shop' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'cannot end with a hyphen' }),
  ).toBeVisible();
  expect(sent).toHaveLength(0);

  await address.fill('glass-labs');
  await page.getByRole('radio', { name: 'Sunset' }).check();

  // The preview follows every choice before anything is saved.
  const preview = page.getByRole('region', { name: 'Live preview' });
  await expect(preview.getByText('Not saved yet')).toBeVisible();
  await expect(preview.getByRole('heading', { level: 1, name: 'Glass Labs' })).toBeVisible();
  await page.getByLabel('Banner title').fill('Glass interfaces');
  await page.getByLabel('Banner description').fill('Made to be seen through.');
  await expect(preview.getByRole('heading', { level: 1, name: 'Glass interfaces' })).toBeVisible();
  await expect(preview.getByText('Made to be seen through.')).toBeVisible();
  await page.getByRole('radio', { name: 'Waves' }).check({ force: true });
  await expect(preview.locator('header[data-banner="waves"]')).toBeVisible();
  await page.getByRole('radio', { name: 'Overlay' }).check({ force: true });
  await page.getByRole('radio', { name: 'Storefront' }).check({ force: true });
  await page.getByRole('button', { name: 'Add highlight' }).click();
  await page.getByLabel('Highlight 1 title').fill('Fast delivery');
  await page.getByLabel('Highlight 1 text').fill('Within a day');
  await preview.getByText('Fast delivery').waitFor();
  await page.getByLabel('Promo block').check();
  await page.getByLabel('Promo title').fill('Spring drop');
  await page.getByLabel('Promo text').fill('Fresh work');
  await page.getByLabel('Promo button').fill('See it');
  await expect(preview.getByRole('heading', { name: 'Spring drop' })).toBeVisible();
  await expect(preview.getByRole('heading', { name: 'Shop by category' })).toBeVisible();
  await expect(preview.locator('[data-card="overlay"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Mobile' }).click();
  await expect(page.getByRole('button', { name: 'Mobile' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A chosen picture appears at once and is only sent on save.
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQX/z/PwAFZwLBBW6bhwAAAABJRU5ErkJggg==',
    'base64',
  );
  await page
    .getByLabel('Choose picture')
    .setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: pixel });
  await expect(preview.locator('header[data-cover]')).toBeVisible();
  expect(sent).toHaveLength(0);
  await page.getByRole('button', { name: 'Create Shop' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved\.$/ })).toBeVisible();
  // Only the fields of the form are sent: never an owner, version or state of ours.
  expect(sent[0]).toEqual({
    method: 'POST',
    body: {
      slug: 'glass-labs',
      name: 'Glass Labs',
      tagline: '',
      about: '',
      theme: 'sunset',
      bannerStyle: 'waves',
      cardStyle: 'overlay',
      bannerTitle: 'Glass interfaces',
      bannerText: 'Made to be seen through.',
      layout: 'storefront',
      storefront: {
        ...front,
        highlights: [{ icon: 'box', title: 'Fast delivery', text: 'Within a day' }],
        promo: { enabled: true, title: 'Spring drop', text: 'Fresh work', button: 'See it' },
      },
      published: false,
    },
  });
  expect(sent[1]).toEqual({ method: 'POST', banner: true });

  await page.getByRole('checkbox', { name: 'Make my shop public' }).check();
  await page.getByRole('button', { name: 'Save Shop' }).click();
  await expect(page.getByText('Saved. Your shop is public.')).toBeVisible();
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    await setColorScheme(page, scheme);
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axe.violations).toEqual([]);
  }

  await page.getByRole('link', { name: 'View shop' }).click();
  await expect(page).toHaveURL(/\/shop\/glass-labs$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Glass interfaces' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Astronaut App/ }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Spring drop' })).toBeVisible();
  await expect(page.getByText('Fast delivery')).toBeVisible();
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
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
      path: `.playwright/shop-${test.info().project.name}-${scheme}.png`,
      fullPage: true,
    });
  }
});

test('a shop that is not published is not available', async ({ page }) => {
  await page.route('**/api/v1/marketplace/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    return path.endsWith('/options')
      ? route.fulfill({ json: options })
      : route.fulfill({ status: 404, json: { code: 'NOT_FOUND' } });
  });
  await page.goto('/shop/nobody');
  await expect(page.getByText('This shop isn’t available.')).toBeVisible();
});
