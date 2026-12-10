import AxeBuilder from '@axe-core/playwright';
import {
  accountRoutes,
  expect,
  mockApi,
  pendingAccount,
  routes,
  setColorScheme,
  test,
} from './fixtures';

for (const route of routes) {
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    test(`${route.path} has no WCAG A/AA violations (${scheme})`, async ({ page }) => {
      await setColorScheme(page, scheme);
      await page.goto(route.path);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const summary = results.violations.map(
        ({ id, impact, nodes }) =>
          `${id} [${impact}] ×${nodes.length}: ${nodes[0]?.target.join(' ')}`,
      );
      expect(summary).toEqual([]);
    });
  }
}

for (const route of accountRoutes) {
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    test(`${route.path} has no WCAG A/AA violations (${scheme})`, async ({ page }) => {
      await setColorScheme(page, scheme);
      await mockApi(page, { 'GET account': { json: pendingAccount } });
      await page.goto(route.path);
      await expect(page.getByRole('heading', { level: 1 })).toContainText(route.heading);
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(
        results.violations.map(
          ({ id, nodes }) => `${id} ×${nodes.length}: ${nodes[0]?.target.join(' ')}`,
        ),
      ).toEqual([]);
    });
  }
}
