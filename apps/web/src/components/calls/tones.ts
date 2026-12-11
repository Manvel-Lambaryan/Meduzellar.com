/**
 * Call tones made with Web Audio (MA-DEC-036): no audio files, nothing to download. Browsers
 * keep audio silent until the person has interacted with the page; then the tones play.
 */

type Stop = () => void;

function pattern(frequencies: number[], onMs: number, offMs: number, gain: number): Stop {
  let context: AudioContext;
  try {
    context = new AudioContext();
  } catch {
    return () => {};
  }
  void context.resume().catch(() => {});
  const volume = context.createGain();
  volume.gain.value = 0;
  volume.connect(context.destination);
  const oscillators = frequencies.map((frequency) => {
    const oscillator = context.createOscillator();
    oscillator.frequency.value = frequency;
    oscillator.connect(volume);
    oscillator.start();
    return oscillator;
  });
  let stopped = false;
  const cycle = () => {
    if (stopped) return;
    const now = context.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setValueAtTime(0, now);
    volume.gain.linearRampToValueAtTime(gain, now + 0.03);
    volume.gain.setValueAtTime(gain, now + onMs / 1000 - 0.03);
    volume.gain.linearRampToValueAtTime(0, now + onMs / 1000);
  };
  cycle();
  const timer = window.setInterval(cycle, onMs + offMs);
  return () => {
    if (stopped) return;
    stopped = true;
    window.clearInterval(timer);
    for (const oscillator of oscillators) oscillator.stop();
    void context.close().catch(() => {});
  };
}

/** What the caller hears while it rings: a calm 425 Hz tone, 1 s on, 4 s off. */
export function ringback(): Stop {
  return pattern([425], 1000, 4000, 0.06);
}

/** What the person being called hears: a soft two-tone ring, every two seconds. */
export function ringtone(): Stop {
  let stopHigh: Stop = () => {};
  const stopLow = pattern([659], 350, 1650, 0.08);
  const timer = window.setTimeout(() => {
    stopHigh = pattern([880], 350, 1650, 0.07);
  }, 400);
  return () => {
    window.clearTimeout(timer);
    stopLow();
    stopHigh();
  };
}
