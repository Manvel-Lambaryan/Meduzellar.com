import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const preLaunch = fileURLToPath(new URL('../../pre-launch/', import.meta.url));
const platformWeb = fileURLToPath(new URL('../', import.meta.url));

const groups = [
  {
    from: join(preLaunch, 'src/app/barev'),
    to: join(platformWeb, 'src/generated/welcome'),
    files: [
      'ecosystem-section.tsx',
      'page.tsx',
      'welcome-intro.tsx',
      'welcome-theme.css',
      'welcome.module.css',
    ],
  },
  {
    from: join(preLaunch, 'public/brand/welcome'),
    to: join(platformWeb, 'public/welcome-preview-assets'),
    files: ['environment-light.webp', 'favicon.svg', 'meduza.webp', 'wordmark.webp'],
  },
  {
    from: join(preLaunch, 'src/app'),
    to: join(platformWeb, 'src/generated/not-found'),
    files: ['not-found.tsx', 'not-found-shell.tsx', 'not-found.module.css'],
  },
  {
    from: join(preLaunch, 'public/brand/404'),
    to: join(platformWeb, 'public/not-found-preview-assets'),
    files: [
      'crystalline-404.webp',
      'lab-environment.svg',
      'lab-foreground.webp',
      'meduza-stage-480.avif',
      'meduza-stage-823.avif',
      'meduza-stage.webp',
    ],
  },
];

try {
  await Promise.all(
    groups.map(async ({ from, to, files }) => {
      await mkdir(to, { recursive: true });
      await Promise.all(files.map((name) => copyFile(join(from, name), join(to, name))));
    }),
  );
  const source = await readFile(join(preLaunch, 'src/app/barev/welcome-experience.tsx'), 'utf8');
  const getStarted = /<a className=\{styles\.cta\} href="#platform">(\s+Get Started[^\n]+\s+)<\/a>/;
  const localLink = '<TransitionLink className={styles.cta} href="/workspace/choose">';
  const localImport = "import { TransitionLink } from '../../app/transition-coordinator';";
  const sourceWithLink = source.replace(getStarted, `${localLink}$1</TransitionLink>`);
  if (!sourceWithLink.includes(localLink)) {
    throw new Error('The Welcome preview source changed its Get Started link.');
  }
  const localExperience = sourceWithLink.replace(
    "import { TransitionLink } from '../transition-coordinator';",
    localImport,
  );
  await writeFile(
    join(platformWeb, 'src/generated/welcome/welcome-experience.tsx'),
    localExperience.includes(localImport)
      ? localExperience
      : localExperience.replace(/('use client';\r?\n)/, `$1\n${localImport}\n`),
  );
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  throw new Error(
    'The local Welcome and 404 previews need apps/pre-launch from the full repository checkout.',
    { cause: error },
  );
}
