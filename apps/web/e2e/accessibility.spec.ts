import AxeBuilder from '@axe-core/playwright';
import { expect, routes, setColorScheme, test } from './fixtures';

for (const route of routes) {
  for (const scheme of ['light', 'dark'] as const) {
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
