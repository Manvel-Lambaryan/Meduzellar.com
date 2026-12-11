/**
 * Pure helpers for voice calls (MA-DEC-036): what went wrong with the microphone, how good
 * the connection is, and how a call ended, in words a person can act on.
 */

export type MicProblem =
  'unsupported' | 'insecure' | 'policy' | 'blocked' | 'system' | 'missing' | 'busy' | 'unknown';

/**
 * Tells apart the four reasons a microphone is refused, which browsers all report as
 * `NotAllowedError`: the page's Permissions-Policy, the person's choice for this site, the
 * operating system's privacy setting, or no secure context. Device problems are separate.
 */
export function micProblem(
  error: unknown,
  context: {
    secure: boolean;
    policyAllows: boolean | null;
    permission: 'granted' | 'denied' | 'prompt' | null;
  },
): MicProblem {
  if (!context.secure) return 'insecure';
  // DOMException is not an Error everywhere: read its fields directly.
  const fields = (typeof error === 'object' && error !== null ? error : {}) as {
    name?: unknown;
    message?: unknown;
  };
  const name = typeof fields.name === 'string' ? fields.name : '';
  const message = typeof fields.message === 'string' ? fields.message : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (context.policyAllows === false) return 'policy';
    // Chrome: "Permission denied by system"; the site permission itself is then not denied.
    if (/system/i.test(message) || context.permission === 'granted') return 'system';
    return 'blocked';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing';
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError')
    return 'busy';
  if (name === 'TypeError') return 'unsupported';
  return 'unknown';
}

export const micProblemText: Record<MicProblem, string> = {
  unsupported: 'This browser can’t make voice calls.',
  insecure: 'Voice calls need a secure page (https or localhost).',
  policy: 'This page isn’t allowed to use the microphone.',
  blocked:
    'Microphone access is blocked for this site. Allow it in your browser’s site settings, then try again.',
  system:
    'Your computer’s privacy settings block the microphone for this browser. Allow it in the system settings (on a Mac: System Settings › Privacy & Security › Microphone), then try again.',
  missing: 'No microphone was found. Connect one and try again.',
  busy: 'The microphone is in use by another app or couldn’t be started.',
  unknown: 'The microphone couldn’t be started.',
};

export type Quality = 'good' | 'fair' | 'poor';

/**
 * Connection quality from real WebRTC statistics over the last interval: round-trip time of
 * the selected candidate pair, and the share of audio packets lost.
 */
export function qualityOf(sample: {
  roundTripSeconds: number | null;
  packetsReceived: number;
  packetsLost: number;
}): Quality | null {
  const total = sample.packetsReceived + sample.packetsLost;
  if (sample.roundTripSeconds === null && total === 0) return null;
  const loss = total > 0 ? sample.packetsLost / total : 0;
  const rtt = sample.roundTripSeconds ?? 0;
  if (rtt < 0.3 && loss < 0.02) return 'good';
  if (rtt < 0.6 && loss < 0.08) return 'fair';
  return 'poor';
}

export type EndState = 'ENDED' | 'MISSED' | 'DECLINED' | 'CANCELLED' | 'BUSY' | 'FAILED';

/** The last line a call shows, from this person's side. */
export function endText(state: EndState, outgoing: boolean, name: string): string {
  switch (state) {
    case 'ENDED':
      return 'Call ended';
    case 'MISSED':
      return outgoing ? `${name} didn’t answer` : 'Missed call';
    case 'DECLINED':
      return outgoing ? `${name} declined the call` : 'Call declined';
    case 'CANCELLED':
      return outgoing ? 'Call cancelled' : `${name} cancelled the call`;
    case 'BUSY':
      return `${name} is on another call`;
    case 'FAILED':
      return 'The call couldn’t connect';
  }
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}
