import assert from 'node:assert/strict';
import test from 'node:test';
import { findRasterReferences, validateImagePath } from './check-image-formats.mjs';

test('raster images must be WebP', () => {
  assert.match(validateImagePath('apps/web/public/art/hero.png'), /WebP/);
  assert.match(validateImagePath('docs/design/pages/01-welcome/desktop-dark.jpg'), /WebP/);
  assert.match(validateImagePath('apps/web/public/brand/404/meduza-560.avif'), /WebP/);
  assert.equal(validateImagePath('apps/web/public/art/hero.webp'), null);
});

test('icons must be SVG', () => {
  assert.match(validateImagePath('apps/web/src/app/favicon.ico'), /SVG/);
  assert.match(validateImagePath('apps/web/public/icons/search.webp'), /SVG/);
  assert.match(validateImagePath('apps/web/public/brand/user-icon.png'), /SVG/);
  assert.equal(validateImagePath('apps/web/public/brand/welcome/favicon.svg'), null);
  assert.equal(validateImagePath('apps/web/public/icons/search.svg'), null);
});

test('Playwright baselines and non-images are exempt', () => {
  assert.equal(validateImagePath('apps/web/e2e/__screenshots__/desktop/welcome-dark.png'), null);
  assert.equal(validateImagePath('apps/web/src/app/page.tsx'), null);
});

test('source code may only reference WebP raster images', () => {
  assert.deepEqual(findRasterReferences(`url('/brand/a.png') src="/b.jpg?v=1"`), [
    '/brand/a.png',
    '/b.jpg',
  ]);
  assert.deepEqual(findRasterReferences(`src="/brand/a.webp" href="/icon.svg"`), []);
});
