import { expect, routes, setColorScheme, test } from './fixtures';

/**
 * Visual regression baselines, one set per operating system (`<name>-<platform>.png`, see
 * docs/LOCAL_DEVELOPMENT.md). A failure means the rendered page changed. If the change is
 * intended, review the diff in the HTML report and update the baseline with
 * `pnpm --filter @meduzellar/web test:e2e:update`.
 */
for (const route of routes) {
  for (const scheme of route.schemes) {
    test(`${route.name} matches the ${scheme} baseline`, async ({ page }) => {
      await setColorScheme(page, scheme);
      await page.goto(route.path);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      await expect(page).toHaveScreenshot(`${route.name}-${scheme}.png`);
    });
  }
}
