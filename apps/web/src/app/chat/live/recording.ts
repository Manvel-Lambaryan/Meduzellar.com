/** Pure helpers for voice recordings (MA-DEC-035), kept apart from the React code. */

const waveformLevels = 64;

/** Up to 64 levels (0–255) summarizing the whole recording, loudest sample per slice. */
export function summarize(levels: number[], count = waveformLevels): number[] {
  if (!levels.length) return [];
  const slices = Math.min(count, levels.length);
  const out: number[] = [];
  for (let index = 0; index < slices; index++) {
    const from = Math.floor((index * levels.length) / slices);
    const to = Math.max(from + 1, Math.floor(((index + 1) * levels.length) / slices));
    out.push(Math.max(...levels.slice(from, to)));
  }
  // Levels are 0–1; a quiet recording is scaled up, silence stays flat.
  const peak = Math.max(...out, 0.01);
  return out.map((level) => Math.round((level / peak) * 255));
}
