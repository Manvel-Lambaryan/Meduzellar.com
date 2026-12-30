export function playbackDecision(visibility: number, eligible: boolean, paused: boolean) {
  if (!eligible || visibility < 0.5) return 'pause';
  if (paused && visibility >= 0.7) return 'play';
  return 'retain';
}

export function captionText(format: 'srt' | 'vtt', input: string): string | null {
  if (!input || input.length > 10000 || input.includes(String.fromCharCode(0))) return null;
  const text = input.replaceAll('\r', '').trim();
  if (format === 'vtt' && !text.startsWith('WEBVTT\n\n')) return null;
  const cues = text.replace(/^WEBVTT\n\n/, '').split(/\n{2,}/);
  const normalized: string[] = [];
  for (const cue of cues) {
    const match =
      /^(?:\d+\n)?(\d\d:[0-5]\d:[0-5]\d[.,]\d{3}) --> (\d\d:[0-5]\d:[0-5]\d[.,]\d{3})\n([\s\S]+)$/.exec(
        cue,
      );
    const start = match?.[1]?.replace(',', '.');
    const end = match?.[2]?.replace(',', '.');
    if (!start || !end || start >= end || !match?.[3] || /[<>]/u.test(match[3])) return null;
    normalized.push(start + ' --> ' + end + '\n' + match[3]);
  }
  return 'WEBVTT\n\n' + normalized.join('\n\n') + '\n';
}
