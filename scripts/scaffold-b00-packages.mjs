import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const shells = [
  ['contracts', '@meduzellar/contracts'],
  ['shared-kernel', '@meduzellar/shared-kernel'],
  ['ui', '@meduzellar/ui'],
  ['configuration', '@meduzellar/configuration'],
  ['testing', '@meduzellar/testing'],
  ...['marketplace', 'professional-network', 'messenger', 'custom-ai'].map((name) => [
    `domains/${name}`,
    `@meduzellar/domain-${name}`,
  ]),
  ...[
    'identity',
    'organizations',
    'authorization',
    'verification',
    'billing',
    'payments',
    'ledger',
    'storage',
    'notifications',
    'ai-gateway',
    'search',
    'trust-safety',
    'audit',
    'admin-operations',
    'support',
    'configuration',
  ].map((name) => [`shared-platform/${name}`, `@meduzellar/shared-${name}`]),
];

for (const [directory, name] of shells) {
  const target = join('packages', directory);
  mkdirSync(target, { recursive: true });
  const manifest = join(target, 'package.json');
  const entry = join(target, 'index.mjs');
  if (!existsSync(manifest)) {
    writeFileSync(
      manifest,
      JSON.stringify(
        {
          name,
          version: '0.0.0',
          private: true,
          type: 'module',
          exports: { '.': './index.mjs' },
        },
        null,
        2,
      ) + '\n',
    );
  }
  if (!existsSync(entry)) writeFileSync(entry, 'export {};\n');
}
