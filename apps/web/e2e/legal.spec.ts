import AxeBuilder from '@axe-core/playwright';
import { expect, setColorScheme, test } from './fixtures';

const pages = [
  { path: '/privacy', title: 'Privacy Policy' },
  { path: '/terms', title: 'Terms of Service' },
];

for (const { path, title } of pages) {
  for (const scheme of ['light', 'dark', 'midnight'] as const) {
    test(`${path} is readable and accessible (${scheme})`, async ({ page }, info) => {
      await setColorScheme(page, scheme);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();
      expect(axe.violations).toEqual([]);
      await page.screenshot({
        path: `.playwright/legal/${info.project.name}-${scheme}${path}.png`,
        fullPage: true,
      });
    });
  }
}

test('the sign-up form links to both documents', async ({ page }) => {
  await page.goto('/register');
  for (const { path, title } of pages) {
    await expect(page.getByRole('link', { name: title })).toHaveAttribute('href', path);
  }
});
