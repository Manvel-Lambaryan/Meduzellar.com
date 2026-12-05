import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Image format policy (owner decision, 2026-12-05):
 * - every raster image in the repository is WebP;
 * - every icon (favicon, app icon, anything named or filed as an icon) is SVG.
 */

const root = resolve(import.meta.dirname, '..');
const rasterExtension = /\.(?:png|jpe?g|gif|avif|bmp|tiff?|ico|heic|heif|jxl)$/i;
const imageExtension = /\.(?:png|jpe?g|gif|avif|bmp|tiff?|ico|heic|heif|jxl|webp|svg)$/i;
const iconName = /(?:^|[/._-])(?:icons?|favicons?|apple-touch-icon)(?:[/._-]|$)/i;
const sourceRoots = ['apps/web/src', 'apps/api/src', 'apps/worker/src', 'packages'];
const sourceExtension = /\.(?:ts|tsx|js|mjs|css)$/;
const rasterReference =
  /['"(/][^'"()\s]*\.(?:png|jpe?g|gif|avif|bmp|tiff?|heic|heif|jxl)(?=['")?#\s])/gi;

/** Playwright's toHaveScreenshot only writes PNG, so its baselines are exempt. */
const exemptions = [/^apps\/web\/e2e\/__screenshots__\/.+\.png$/];

export function validateImagePath(path) {
  const normalized = path.replaceAll('\\', '/');
  if (!imageExtension.test(normalized)) return null;
  if (exemptions.some((pattern) => pattern.test(normalized))) return null;
  if (iconName.test(normalized) && !/\.svg$/i.test(normalized)) {
    return 'Icons must be SVG';
  }
  if (rasterExtension.test(normalized)) return 'Raster images must be WebP';
  return null;
}

export function findRasterReferences(text) {
  return [...text.matchAll(rasterReference)].map((match) => match[0].slice(1));
}

function repositoryFiles() {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return output.split('\0').filter((file) => file && existsSync(join(root, file)));
}

export function checkImageFormats(files = repositoryFiles()) {
  const errors = [];
  for (const file of files) {
    const reason = validateImagePath(file);
    if (reason) errors.push(`${file}: ${reason}`);
    if (
      sourceExtension.test(file) &&
      sourceRoots.some((sourceRoot) => file.startsWith(`${sourceRoot}/`))
    ) {
      let text;
      try {
        text = readFileSync(join(root, file), 'utf8');
      } catch {
        continue;
      }
      for (const reference of findRasterReferences(text)) {
        errors.push(`${file}: Raster images must be WebP: ${reference}`);
      }
    }
  }
  return errors;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const errors = checkImageFormats();
  if (errors.length) {
    process.stderr.write(errors.join('\n') + '\n');
    process.exitCode = 1;
  } else {
    process.stdout.write('Image formats: passed (raster images WebP, icons SVG)\n');
  }
}
