import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const preLaunch = fileURLToPath(new URL("..", import.meta.url));
const platformWeb = fileURLToPath(new URL("../../web/", import.meta.url));

const groups = [
  {
    from: join(platformWeb, "src/app/welcome"),
    to: join(preLaunch, "src/generated/welcome"),
    files: [
      "ecosystem-section.tsx",
      "page.tsx",
      "welcome-experience.tsx",
      "welcome-intro.tsx",
      "welcome-theme.css",
      "welcome.module.css",
    ],
  },
  {
    from: join(platformWeb, "public/brand/welcome"),
    to: join(preLaunch, "public/brand/welcome"),
    files: ["environment-light.webp", "favicon.svg", "meduza.webp", "wordmark.webp"],
  },
];

try {
  await Promise.all(
    groups.map(async ({ from, to, files }) => {
      await mkdir(to, { recursive: true });
      await Promise.all(files.map((name) => copyFile(join(from, name), join(to, name))));
    }),
  );
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
  throw new Error(
    "Welcome source is required from apps/web. Build from the full checkout and enable source files outside the Root Directory on Vercel.",
    { cause: error },
  );
}
