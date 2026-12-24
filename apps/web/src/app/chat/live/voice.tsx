'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import styles from '../chat.module.css';
import { Icon } from '../icons';
import { summarize } from './recording';
import { durationText } from './thread';

/**
 * Voice messages (MA-DEC-035): recording with the browser's MediaRecorder and playback of
 * stored recordings. Audio is uploaded over HTTP once and played from the authenticated,
 * same-origin endpoint; nothing here touches the socket.
 */

export const maxVoiceMs = 300_000;
const minVoiceMs = 500;
const liveBars = 48;

/** What MediaRecorder can produce here and the server accepts, best first. */
const recorderTypes = [
  'audio/webm;codecs=opus',
  'audio/ogg;codecs=opus',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/webm',
];
const acceptedContainers = ['audio/webm', 'audio/ogg', 'audio/mp4'];

function recorderType(): string | null {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return null;
  if (!navigator.mediaDevices?.getUserMedia) return null;
  return recorderTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export type Recording = {
  blob: Blob;
  url: string;
  type: string;
  durationMs: number;
  waveform: number[];
};

export type RecorderState =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'recording'; elapsedMs: number; bars: number[] }
  | { phase: 'preview'; recording: Recording };

type Session = {
  stream: MediaStream;
  recorder: MediaRecorder;
  context: AudioContext | null;
  chunks: Blob[];
  levels: number[];
  startedAt: number;
  timer: number;
  /** What to do with the recording once the recorder has flushed its last chunk. */
  then: 'preview' | 'discard' | ((recording: Recording) => void);
};

/**
 * Microphone recording as a small state machine: idle → starting → recording → preview.
 * Every exit path stops the microphone and the audio graph. `announce` reports what went
 * wrong in words a person can act on.
 */
export function useVoiceRecorder(announce: (text: string) => void) {
  const [state, setState] = useState<RecorderState>({ phase: 'idle' });
  const session = useRef<Session | null>(null);
  const previewUrl = useRef<string | null>(null);
  /** Changes when a start is given up while the browser still asks for the microphone. */
  const turn = useRef(0);

  const release = useCallback(() => {
    const current = session.current;
    if (!current) return;
    window.clearInterval(current.timer);
    current.stream.getTracks().forEach((track) => track.stop());
    void current.context?.close().catch(() => undefined);
    session.current = null;
  }, []);

  const forgetPreview = useCallback(() => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }, []);

  // Leaving the conversation or the page: the microphone never stays on.
  useEffect(
    () => () => {
      turn.current += 1;
      const current = session.current;
      if (current) {
        current.then = 'discard';
        if (current.recorder.state !== 'inactive') current.recorder.stop();
      }
      release();
      forgetPreview();
    },
    [forgetPreview, release],
  );

  const start = useCallback(async () => {
    if (session.current || state.phase === 'starting') return;
    const type = recorderType();
    if (!type) {
      announce('Voice messages aren’t supported in this browser.');
      return;
    }
    forgetPreview();
    const own = (turn.current += 1);
    setState({ phase: 'starting' });
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      if (turn.current !== own) return;
      const name = error instanceof DOMException ? error.name : '';
      announce(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'Microphone access is blocked. Allow it in your browser’s site settings to record.'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'No microphone was found.'
            : 'The microphone couldn’t be started. Check that no other app is using it.',
      );
      setState({ phase: 'idle' });
      return;
    }

    if (turn.current !== own) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      announce('Voice messages aren’t supported in this browser.');
      setState({ phase: 'idle' });
      return;
    }

    // Levels for the live waveform and the stored summary. Without Web Audio the recording
    // still works; the waveform is then flat.
    let context: AudioContext | null;
    let sample: () => number = () => 0;
    try {
      const audioContext = new AudioContext();
      context = audioContext;
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Float32Array(analyser.fftSize);
      sample = () => {
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0;
        for (const value of buffer) sum += value * value;
        // RMS, lifted so ordinary speech fills the bar.
        return Math.min(1, Math.sqrt(sum / buffer.length) * 4);
      };
    } catch {
      context = null;
    }

    const current: Session = {
      stream,
      recorder,
      context,
      chunks: [],
      levels: [],
      startedAt: performance.now(),
      timer: 0,
      then: 'preview',
    };
    session.current = current;

    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size) current.chunks.push(event.data);
    });
    recorder.addEventListener('stop', () => {
      const durationMs = Math.min(maxVoiceMs, performance.now() - current.startedAt);
      const container = (recorder.mimeType || type).split(';')[0]!.trim();
      const then = current.then;
      release();
      if (then === 'discard') {
        setState({ phase: 'idle' });
        return;
      }
      if (!acceptedContainers.includes(container)) {
        announce('This browser records in a format that can’t be sent.');
        setState({ phase: 'idle' });
        return;
      }
      if (durationMs < minVoiceMs || !current.chunks.length) {
        announce('That recording was too short. Hold on a little longer.');
        setState({ phase: 'idle' });
        return;
      }
      const blob = new Blob(current.chunks, { type: container });
      const url = URL.createObjectURL(blob);
      previewUrl.current = url;
      const recording: Recording = {
        blob,
        url,
        type: container,
        durationMs,
        waveform: summarize(current.levels),
      };
      if (typeof then === 'function') then(recording);
      else setState({ phase: 'preview', recording });
    });
    recorder.addEventListener('error', () => {
      current.then = 'discard';
      announce('Recording stopped because of a microphone error.');
      if (recorder.state !== 'inactive') recorder.stop();
      else {
        release();
        setState({ phase: 'idle' });
      }
    });
    // The track ends when the device is unplugged or permission is revoked mid-recording.
    // It is muted when the system takes the microphone away, for a phone call for example.
    for (const interrupted of ['ended', 'mute'])
      stream.getAudioTracks()[0]?.addEventListener(interrupted, () => {
        if (recorder.state === 'inactive') return;
        announce('The microphone stopped. What was recorded is kept.');
        recorder.stop();
      });

    recorder.start(250);
    setState({ phase: 'recording', elapsedMs: 0, bars: [] });
    current.timer = window.setInterval(() => {
      const level = sample();
      current.levels.push(level);
      const elapsedMs = performance.now() - current.startedAt;
      setState({ phase: 'recording', elapsedMs, bars: current.levels.slice(-liveBars) });
      if (elapsedMs >= maxVoiceMs && recorder.state === 'recording') {
        announce('Voice messages can be up to 5 minutes long. Recording stopped.');
        recorder.stop();
      }
    }, 100);
  }, [announce, forgetPreview, release, state.phase]);

  /** Stop and keep the recording for a preview. */
  const stop = useCallback(() => {
    const current = session.current;
    if (!current || current.recorder.state === 'inactive') return;
    current.then = 'preview';
    current.recorder.stop();
  }, []);

  /** Stop (if recording) and hand the finished recording over, without a preview. */
  const finish = useCallback(
    (use: (recording: Recording) => void) => {
      if (state.phase === 'preview') {
        use(state.recording);
        return;
      }
      const current = session.current;
      if (!current || current.recorder.state === 'inactive') return;
      current.then = (recording) => {
        setState({ phase: 'preview', recording });
        use(recording);
      };
      current.recorder.stop();
    },
    [state],
  );

  /** Throw the recording away and give the composer back. */
  const discard = useCallback(() => {
    turn.current += 1;
    const current = session.current;
    if (current && current.recorder.state !== 'inactive') {
      current.then = 'discard';
      current.recorder.stop();
    } else {
      release();
      setState({ phase: 'idle' });
    }
    forgetPreview();
  }, [forgetPreview, release]);

  return { state, start, stop, finish, discard };
}

/** Bars for a waveform of `levels` (0–255), stretched or shrunk to `count`. */
function bars(levels: number[], count: number): number[] {
  if (!levels.length) return Array.from({ length: count }, () => 0.12);
  return Array.from({ length: count }, (_, index) => {
    const level = levels[Math.floor((index * levels.length) / count)] ?? 0;
    return Math.max(0.12, level / 255);
  });
}

const speeds = [1, 1.5, 2] as const;
const playEvent = 'mz-voice-play';

/** Pauses every recording, audio file and video on the page except the one that starts. */
export const playOnly = (element: HTMLMediaElement | null) =>
  document.dispatchEvent(new CustomEvent(playEvent, { detail: element }));

/** Pauses this element when another one starts. */
export function useExclusive(media: RefObject<HTMLMediaElement | null>) {
  useEffect(() => {
    const onPlay = (event: Event) => {
      if ((event as CustomEvent<HTMLMediaElement | null>).detail !== media.current)
        media.current?.pause();
    };
    document.addEventListener(playEvent, onPlay);
    return () => document.removeEventListener(playEvent, onPlay);
  }, [media]);
}

/** Playback of one recording or audio file: the element's props and what the controls need. */
export function usePlayback(durationMs: number | null) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [found, setFound] = useState(0);
  const [rate, setRate] = useState<(typeof speeds)[number]>(1);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const seconds = durationMs ? durationMs / 1000 : found;
  useExclusive(audio);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = rate;
  }, [rate]);

  function seek(to: number) {
    const value = Math.max(0, Math.min(seconds, to));
    setPosition(value);
    const element = audio.current;
    if (element) element.currentTime = value;
  }

  async function toggle() {
    const element = audio.current;
    if (!element) return;
    if (!element.paused) {
      element.pause();
      return;
    }
    // After a failure the same element asks the server again.
    if (failed) element.load();
    setFailed(false);
    if (seconds && position >= seconds - 0.05) seek(0);
    playOnly(element);
    try {
      setLoading(true);
      element.playbackRate = rate;
      await element.play();
    } catch (error) {
      // An interrupted play() (pause, another recording) is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return {
    playing,
    position,
    seconds,
    rate,
    failed,
    loading,
    seek,
    toggle,
    nextRate: () => setRate(speeds[(speeds.indexOf(rate) + 1) % speeds.length]!),
    audioProps: {
      ref: audio,
      onPlay: () => setPlaying(true),
      onPause: () => setPlaying(false),
      onWaiting: () => setLoading(true),
      onPlaying: () => setLoading(false),
      onEnded: () => {
        setPlaying(false);
        setPosition(seconds);
      },
      onTimeUpdate: (event: SyntheticEvent<HTMLAudioElement>) => {
        const time = event.currentTarget.currentTime;
        if (Number.isFinite(time)) setPosition(seconds ? Math.min(time, seconds) : time);
      },
      onDurationChange: (event: SyntheticEvent<HTMLAudioElement>) => {
        const { duration } = event.currentTarget;
        if (Number.isFinite(duration)) setFound(duration);
      },
      onError: () => {
        setPlaying(false);
        setLoading(false);
        setFailed(true);
      },
    },
  };
}

/**
 * Plays one voice recording: play/pause, a waveform that shows progress and seeks on click,
 * drag or arrow keys, the time, and (for stored messages) 1×, 1.5× and 2× speed. Only one
 * recording plays at a time on the page.
 */
export function VoicePlayer({
  src,
  durationMs,
  waveform,
  speed = true,
  label = 'Voice message',
}: {
  src: string;
  durationMs: number;
  waveform: number[];
  speed?: boolean;
  label?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const { playing, position, seconds, rate, failed, loading, seek, toggle, nextRate, audioProps } =
    usePlayback(durationMs);
  const progress = seconds ? Math.min(1, position / seconds) : 0;
  const levels = bars(waveform, 22);

  function seekFromPointer(event: PointerEvent<HTMLDivElement>) {
    const box = track.current?.getBoundingClientRect();
    if (!box || !box.width) return;
    const ratio = (event.clientX - box.left) / box.width;
    seek((document.dir === 'rtl' ? 1 - ratio : ratio) * seconds);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 10 : 5;
    const keys: Record<string, number> = {
      ArrowRight: position + step,
      ArrowUp: position + step,
      ArrowLeft: position - step,
      ArrowDown: position - step,
      Home: 0,
      End: seconds,
    };
    const target = keys[event.key];
    if (target === undefined) return;
    event.preventDefault();
    seek(target);
  }

  return (
    <div
      className={styles.voice}
      data-playing={playing || undefined}
      data-started={position > 0 || undefined}
      data-testid="voice-player"
    >
      <audio {...audioProps} src={src} preload="metadata" />
      <button
        type="button"
        className={styles.voicePlay}
        aria-label={playing ? `Pause ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}
        onClick={() => void toggle()}
        data-testid="voice-play"
      >
        <Icon name={playing ? 'pause' : 'play'} />
      </button>
      <div className={styles.voiceBody}>
        <div
          ref={track}
          className={styles.voiceWave}
          role="slider"
          tabIndex={0}
          aria-label={`${label} position`}
          aria-valuemin={0}
          aria-valuemax={Math.round(seconds)}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${durationText(position * 1000)} of ${durationText(durationMs)}`}
          onKeyDown={onKeyDown}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            seekFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) seekFromPointer(event);
          }}
        >
          {levels.map((level, index) => (
            <span
              key={index}
              style={{ blockSize: `${Math.round(level * 100)}%` }}
              data-played={(index + 0.5) / levels.length <= progress || undefined}
            />
          ))}
        </div>
        <p className={styles.voiceMeta}>
          <span data-testid="voice-time">
            {failed
              ? 'Can’t play this. Try again'
              : loading
                ? 'Loading…'
                : durationText((playing || position > 0 ? position : seconds) * 1000)}
          </span>
          {speed ? (
            <button
              type="button"
              className={styles.voiceSpeed}
              aria-label={`Playback speed ${rate}×`}
              onClick={nextRate}
              data-testid="voice-speed"
            >
              {rate}×
            </button>
          ) : null}
        </p>
      </div>
    </div>
  );
}

/** The live waveform while recording: the newest levels, right-aligned. */
export function LiveWave({ levels }: { levels: number[] }) {
  const padded = [...Array.from({ length: liveBars - levels.length }, () => 0), ...levels];
  return (
    <div className={styles.voiceLive} aria-hidden="true">
      {padded.map((level, index) => (
        <span key={index} style={{ blockSize: `${Math.max(8, Math.round(level * 100))}%` }} />
      ))}
    </div>
  );
}
