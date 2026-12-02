import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const sourceRoots = ['apps/web/src', 'apps/api/src', 'apps/worker/src', 'packages'];
const extension = /\.(?:ts|tsx|js|mjs)$/;
const importPattern = /(?:from\s*|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g;

export function validateImport(file, specifier) {
  const normalized = file.replaceAll('\\', '/');
  if (specifier.startsWith('@meduzellar/') && specifier.split('/').length > 2) {
    return 'Package deep import is forbidden';
  }
  if (specifier.startsWith('.')) {
    const target = resolve(root, normalized, '..', specifier).replaceAll('\\', '/');
    if (!target.startsWith(root.replaceAll('\\', '/') + '/')) return 'Import leaves workspace';
    const groupDepth =
      normalized.startsWith('packages/domains/') ||
      normalized.startsWith('packages/shared-platform/')
        ? 3
        : 2;
    const sourceGroup = normalized.split('/').slice(0, groupDepth).join('/');
    const targetGroup = relative(root, target)
      .replaceAll('\\', '/')
      .split('/')
      .slice(0, groupDepth)
      .join('/');
    if (sourceGroup !== targetGroup) return 'Relative cross-package import is forbidden';
  }
  if (
    normalized.startsWith('apps/web/') &&
    (specifier.startsWith('@meduzellar/domain-') ||
      specifier.startsWith('@meduzellar/shared-') ||
      specifier === '@meduzellar/configuration')
  )
    return 'Web cannot import server module';
  if (normalized.startsWith('apps/worker/') && specifier === '@meduzellar/api') {
    return 'Worker cannot import API internals';
  }
  if (normalized.startsWith('packages/shared-') && specifier.startsWith('@meduzellar/domain-')) {
    return 'Shared package cannot depend on a domain';
  }
  return null;
}

function walk(directory, files) {
  for (const name of readdirSync(directory)) {
    if (['node_modules', 'dist', '.next'].includes(name)) continue;
    const file = join(directory, name);
    if (statSync(file).isDirectory()) walk(file, files);
    else if (extension.test(file)) files.push(file);
  }
}

export function checkBoundaries() {
  const errors = [];
  for (const sourceRoot of sourceRoots) {
    const files = [];
    walk(join(root, sourceRoot), files);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const source = relative(root, file).split(sep).join('/');
      for (const match of text.matchAll(importPattern)) {
        const specifier = match[1];
        if (!specifier) continue;
        const reason = validateImport(source, specifier);
        if (reason) errors.push(`${source}: ${reason}: ${specifier}`);
      }
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errors = checkBoundaries();
  if (errors.length) {
    process.stderr.write(errors.join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Module boundaries: passed\n');
  }
}
