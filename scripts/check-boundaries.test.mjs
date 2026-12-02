import assert from 'node:assert/strict';
import test from 'node:test';
import { validateImport } from './check-boundaries.mjs';

test('web cannot import private server modules or deep package paths', () => {
  assert.match(
    validateImport('apps/web/src/app/page.tsx', '@meduzellar/domain-marketplace'),
    /Web/,
  );
  assert.match(
    validateImport('apps/web/src/app/page.tsx', '@meduzellar/contracts/private'),
    /deep/,
  );
});

test('worker cannot import API and shared module cannot import domain', () => {
  assert.match(validateImport('apps/worker/src/main.ts', '@meduzellar/api'), /Worker/);
  assert.match(
    validateImport('packages/shared-platform/identity/index.mjs', '@meduzellar/domain-messenger'),
    /Shared/,
  );
});

test('public contracts remain importable', () => {
  assert.equal(validateImport('apps/web/src/app/page.tsx', '@meduzellar/contracts'), null);
});
