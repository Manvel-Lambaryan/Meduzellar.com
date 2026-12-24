'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { call as api, type PersonView } from '../../app/chat/live/api';
import { CallPanel } from './call-panel';
import {
  endText,
  micProblem,
  micProblemText,
  qualityOf,
  type EndState,
  type Quality,
} from './media';
import { ringback, ringtone } from './tones';

/**
 * One-to-one voice calls (MA-DEC-036). Each tab opens its own call socket, separate from the
 * Messenger socket, so a call rings and continues on every signed-in page. The socket only
 * carries call control and WebRTC signaling (SDP and ICE); the audio goes browser to browser
 * over WebRTC (DTLS-SRTP), through STUN or TURN where needed. Nothing is recorded.
 *
 * Roles: the caller always offers and the callee always answers, so offers never collide;
 * the caller restarts ICE when the connection drops. The microphone opens only for a call the
 * person starts or accepts, never while a call is only ringing.
 */

const socketPath = '/api/v1/messenger/socket';
/** Pages that belong to the signed-in app; the call socket starts on the first of them. */
const appPaths =
  /^\/(home|chat|marketplace|seller|shop|onboarding|calls|network|jobs|notifications|search|ai|ai-studio|settings)(\/|$)/;

export type Phase =
  | 'starting'
  | 'ringing'
  | 'incoming'
  | 'accepting'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended';

export type CallView = {
  callId: string | null;
  conversationId: string;
  direction: 'outgoing' | 'incoming';
  peer: PersonView;
  phase: Phase;
  /** Local time the media first connected; the timer counts from here only. */
  connectedAt: number | null;
  muted: boolean;
  quality: Quality | null;
  /** The other person's tab lost its connection for a moment. */
  peerAway: boolean;
  minimized: boolean;
  /** Why the call ended or could not start, in words. */
  endReason: string | null;
  endState: EndState | 'ERROR' | null;
  /** Answered on another tab or device of this person. */
  answeredElsewhere: boolean;
};

export type Devices = {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
  input: string;
  output: string;
  /** `setSinkId` exists: the speaker can be chosen. */
  canChooseOutput: boolean;
};

type CallsApi = {
  /** Calls work here: signed in, a realtime server, and calls enabled. */
  available: boolean;
  view: CallView | null;
  devices: Devices;
  start: (conversationId: string, peer: PersonView) => void;
  accept: () => void;
  leave: () => void;
  toggleMute: () => void;
  setMinimized: (minimized: boolean) => void;
  chooseInput: (deviceId: string) => void;
  chooseOutput: (deviceId: string) => void;
  dismiss: () => void;
};

const CallsContext = createContext<CallsApi | null>(null);

/** The calls API on signed-in pages, or null where calls are not offered. */
export function useCalls(): CallsApi | null {
  const calls = useContext(CallsContext);
  return calls?.available ? calls : null;
}

type Ack = { ok: true; [key: string]: unknown } | { ok: false; code: string; reason?: string };
type IceConfig = { iceServers: RTCIceServer[]; ringSeconds: number };
type Signal =
  | { kind: 'description'; description: { type: 'offer' | 'answer'; sdp: string } }
  | {
      kind: 'candidate';
      candidate: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
        usernameFragment: string | null;
      } | null;
    };

/** What a refused call operation means to the person. */
function refusal(ack: Extract<Ack, { ok: false }>): string {
  if (ack.reason === 'ALREADY_IN_CALL') return 'You’re already in a call, maybe in another tab.';
  if (ack.code === 'RATE_LIMITED') return 'Too many calls. Wait a minute, then try again.';
  if (ack.reason === 'CALLS_NOT_ALLOWED')
    return 'This person doesn’t accept calls from you right now.';
  if (ack.code === 'FORBIDDEN' || ack.code === 'BLOCKED') return 'You can’t call this person.';
  if (ack.code === 'NOT_FOUND' || ack.reason === 'CALL_ENDED') return 'This call has ended.';
  if (ack.code === 'DEPENDENCY_UNAVAILABLE' || ack.code === 'CALLS_UNAVAILABLE')
    return 'Calls aren’t available right now. Try again soon.';
  return 'The call couldn’t be started.';
}

const noDevices: Devices = {
  inputs: [],
  outputs: [],
  input: '',
  output: '',
  canChooseOutput: false,
};

function audioConstraints(deviceId: string): MediaStreamConstraints {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    },
    // Voice calls never ask for the camera.
    video: false,
  };
}

/** Opens the microphone, or says exactly why it can't be opened. */
async function openMicrophone(
  deviceId: string,
): Promise<{ stream: MediaStream } | { problem: string }> {
  const secure = window.isSecureContext;
  if (!secure || !navigator.mediaDevices?.getUserMedia)
    return { problem: micProblemText[secure ? 'unsupported' : 'insecure'] };
  try {
    return { stream: await navigator.mediaDevices.getUserMedia(audioConstraints(deviceId)) };
  } catch (error) {
    // A chosen device that is gone: fall back to the default microphone once.
    if (deviceId && error instanceof DOMException && error.name === 'OverconstrainedError')
      return openMicrophone('');
    const policy = document as Document & {
      permissionsPolicy?: { allowsFeature(feature: string): boolean };
      featurePolicy?: { allowsFeature(feature: string): boolean };
    };
    const allows = policy.permissionsPolicy ?? policy.featurePolicy;
    const permission = await navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((status) => status.state)
      .catch(() => null);
    const problem = micProblem(error, {
      secure,
      policyAllows: allows ? allows.allowsFeature('microphone') : null,
      permission: permission ?? null,
    });
    return { problem: micProblemText[problem] };
  }
}

type Live = {
  callId: string | null;
  direction: 'outgoing' | 'incoming';
  resumeToken: string | null;
  pc: RTCPeerConnection | null;
  stream: MediaStream | null;
  pendingCandidates: RTCIceCandidateInit[];
  stopTone: (() => void) | null;
  timers: number[];
  statsTimer: number | null;
  lastStats: { received: number; lost: number } | null;
  restartTimer: number | null;
  failTimer: number | null;
  iceServers: RTCIceServer[];
};

export function CallProvider({
  realtimeOrigin,
  children,
}: {
  realtimeOrigin: string | null;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [enabled, setEnabled] = useState(false);
  const [available, setAvailable] = useState(false);
  const [view, setView] = useState<CallView | null>(null);
  const [devices, setDevices] = useState<Devices>(noDevices);
  const socketRef = useRef<Socket | null>(null);
  const liveRef = useRef<Live | null>(null);
  const viewRef = useRef<CallView | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const devicesRef = useRef(devices);
  const dismissTimer = useRef<number | null>(null);
  devicesRef.current = devices;

  // The socket starts on the first signed-in app page and stays for the page's life, so a
  // call continues when the person moves to any other page.
  useEffect(() => {
    if (!enabled && realtimeOrigin && pathname && appPaths.test(pathname)) setEnabled(true);
  }, [enabled, pathname, realtimeOrigin]);

  const patch = useCallback((change: Partial<CallView> | null) => {
    setView((current) => {
      const next = change === null ? null : current ? { ...current, ...change } : current;
      viewRef.current = next;
      return next;
    });
  }, []);

  const show = useCallback((next: CallView) => {
    if (dismissTimer.current) window.clearTimeout(dismissTimer.current);
    viewRef.current = next;
    setView(next);
  }, []);

  /** Lets go of everything a call holds: tones, timers, microphone, peer connection. */
  const release = useCallback(() => {
    const live = liveRef.current;
    liveRef.current = null;
    if (!live) return;
    live.stopTone?.();
    for (const timer of live.timers) window.clearTimeout(timer);
    if (live.statsTimer) window.clearInterval(live.statsTimer);
    if (live.restartTimer) window.clearTimeout(live.restartTimer);
    if (live.failTimer) window.clearTimeout(live.failTimer);
    for (const track of live.stream?.getTracks() ?? []) track.stop();
    if (live.pc) {
      live.pc.onicecandidate = null;
      live.pc.ontrack = null;
      live.pc.onconnectionstatechange = null;
      live.pc.close();
    }
    if (audioRef.current) audioRef.current.srcObject = null;
  }, []);

  /** Shows how the call ended for a few seconds, then closes the panel. */
  const ended = useCallback(
    (state: EndState | 'ERROR', reason: string, extra: Partial<CallView> = {}) => {
      release();
      if (!viewRef.current) return;
      patch({
        phase: 'ended',
        endState: state,
        endReason: reason,
        minimized: false,
        peerAway: false,
        ...extra,
      });
      if (dismissTimer.current) window.clearTimeout(dismissTimer.current);
      dismissTimer.current = window.setTimeout(() => patch(null), 4000);
    },
    [patch, release],
  );

  const emit = useCallback(async (event: string, body: object): Promise<Ack> => {
    const socket = socketRef.current;
    if (!socket?.connected) return { ok: false, code: 'DEPENDENCY_UNAVAILABLE' };
    try {
      return (await socket.timeout(10_000).emitWithAck(event, body)) as Ack;
    } catch {
      return { ok: false, code: 'DEPENDENCY_UNAVAILABLE' };
    }
  }, []);

  const sendSignal = useCallback(
    (signal: Signal) => {
      const callId = liveRef.current?.callId;
      if (callId) void emit('call.signal', { callId, signal });
    },
    [emit],
  );

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const track = liveRef.current?.stream?.getAudioTracks()[0];
    setDevices((current) => ({
      inputs: list.filter((d) => d.kind === 'audioinput' && d.deviceId),
      outputs: list.filter((d) => d.kind === 'audiooutput' && d.deviceId),
      input: track?.getSettings().deviceId ?? current.input,
      output: current.output,
      canChooseOutput: typeof HTMLMediaElement.prototype.setSinkId === 'function',
    }));
  }, []);

  /** Puts a new microphone track on the call without renegotiating. */
  const attachStream = useCallback(
    async (stream: MediaStream) => {
      const live = liveRef.current;
      if (!live) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      const track = stream.getAudioTracks()[0]!;
      track.enabled = !viewRef.current?.muted;
      const old = live.stream;
      live.stream = stream;
      const sender = live.pc?.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
      if (sender) await sender.replaceTrack(track).catch(() => {});
      for (const oldTrack of old?.getTracks() ?? []) oldTrack.stop();
      // A Bluetooth headset switched off or a USB microphone unplugged: use the default one.
      track.addEventListener('ended', () => {
        if (liveRef.current?.stream !== stream) return;
        void openMicrophone('').then((result) => {
          if ('stream' in result) void attachStream(result.stream);
          else ended('ERROR', result.problem);
        });
      });
      void refreshDevices();
    },
    [ended, refreshDevices],
  );

  const startStats = useCallback(() => {
    const live = liveRef.current;
    if (!live?.pc || live.statsTimer) return;
    live.statsTimer = window.setInterval(() => {
      const pc = liveRef.current?.pc;
      if (!pc) return;
      void pc.getStats().then((report) => {
        let received = 0;
        let lost = 0;
        let rtt: number | null = null;
        report.forEach((stat: RTCStats & Record<string, unknown>) => {
          if (stat.type === 'inbound-rtp' && stat.kind === 'audio') {
            received += Number(stat.packetsReceived ?? 0);
            lost += Math.max(0, Number(stat.packetsLost ?? 0));
          }
          if (stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded')
            rtt = typeof stat.currentRoundTripTime === 'number' ? stat.currentRoundTripTime : rtt;
        });
        const live = liveRef.current;
        if (!live) return;
        const last = live.lastStats ?? { received: 0, lost: 0 };
        live.lastStats = { received, lost };
        const quality = qualityOf({
          roundTripSeconds: rtt,
          packetsReceived: received - last.received,
          packetsLost: lost - last.lost,
        });
        if (quality !== viewRef.current?.quality) patch({ quality });
      });
    }, 2000);
  }, [patch]);

  /** The peer connection, made once the call is answered. */
  const connect = useCallback(() => {
    const live = liveRef.current;
    if (!live || live.pc || !live.stream) return;
    const pc = new RTCPeerConnection({ iceServers: live.iceServers, bundlePolicy: 'max-bundle' });
    live.pc = pc;
    const track = live.stream.getAudioTracks()[0]!;
    pc.addTrack(track, live.stream);
    pc.onicecandidate = ({ candidate }) =>
      sendSignal({
        kind: 'candidate',
        candidate: candidate
          ? {
              candidate: candidate.candidate,
              sdpMid: candidate.sdpMid,
              sdpMLineIndex: candidate.sdpMLineIndex,
              usernameFragment: candidate.usernameFragment,
            }
          : null,
      });
    pc.ontrack = ({ streams, track: remote }) => {
      const audio = audioRef.current;
      if (!audio) return;
      audio.srcObject = streams[0] ?? new MediaStream([remote]);
      void audio.play().catch(() => {});
    };
    if (live.direction === 'outgoing')
      pc.onnegotiationneeded = async () => {
        try {
          await pc.setLocalDescription();
          if (pc.localDescription)
            sendSignal({
              kind: 'description',
              description: {
                type: pc.localDescription.type as 'offer',
                sdp: pc.localDescription.sdp,
              },
            });
        } catch {
          /* the next negotiationneeded tries again */
        }
      };
    pc.onconnectionstatechange = () => {
      const current = liveRef.current;
      if (!current || current.pc !== pc || !current.callId) return;
      const callId = current.callId;
      const state = pc.connectionState;
      if (state === 'connected') {
        if (current.restartTimer) window.clearTimeout(current.restartTimer);
        if (current.failTimer) window.clearTimeout(current.failTimer);
        current.restartTimer = current.failTimer = null;
        patch({
          phase: 'connected',
          connectedAt: viewRef.current?.connectedAt ?? Date.now(),
          peerAway: false,
        });
        void emit('call.media', { callId, state: 'connected' });
        startStats();
      } else if (state === 'disconnected' || state === 'failed') {
        if (viewRef.current?.phase === 'connected') {
          patch({ phase: 'reconnecting' });
          void emit('call.media', { callId, state: 'reconnecting' });
        }
        // The caller asks for new routes (a changed network, a Wi-Fi to mobile switch).
        if (current.direction === 'outgoing' && !current.restartTimer)
          current.restartTimer = window.setTimeout(
            () => {
              if (liveRef.current === current) {
                current.restartTimer = null;
                pc.restartIce();
              }
            },
            state === 'failed' ? 0 : 2000,
          );
        current.failTimer ??= window.setTimeout(() => {
          if (liveRef.current !== current || pc.connectionState === 'connected') return;
          void emit('call.media', { callId, state: 'failed' });
          ended('FAILED', endText('FAILED', current.direction === 'outgoing', ''));
        }, 20_000);
      }
    };
  }, [emit, ended, patch, sendSignal, startStats]);

  const onSignal = useCallback(
    async ({ callId, signal }: { callId: string; signal: Signal }) => {
      const live = liveRef.current;
      if (!live || live.callId !== callId) return;
      if (!live.pc) connect();
      const pc = live.pc;
      if (!pc) return;
      try {
        if (signal.kind === 'description') {
          // The caller offers, the callee answers: an answer only completes our own offer.
          if (signal.description.type === 'offer' && live.direction === 'outgoing') return;
          if (signal.description.type === 'answer' && pc.signalingState !== 'have-local-offer')
            return;
          await pc.setRemoteDescription(signal.description);
          for (const candidate of live.pendingCandidates.splice(0))
            await pc.addIceCandidate(candidate).catch(() => {});
          if (signal.description.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription)
              sendSignal({
                kind: 'description',
                description: { type: 'answer', sdp: pc.localDescription.sdp },
              });
          }
        } else if (signal.candidate) {
          const candidate: RTCIceCandidateInit = {
            candidate: signal.candidate.candidate,
            sdpMid: signal.candidate.sdpMid,
            sdpMLineIndex: signal.candidate.sdpMLineIndex,
            usernameFragment: signal.candidate.usernameFragment,
          };
          if (pc.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {});
          else live.pendingCandidates.push(candidate);
        }
      } catch {
        /* a broken description: the connection times out and the call fails cleanly */
      }
    },
    [connect, sendSignal],
  );

  const newLive = (direction: Live['direction'], callId: string | null): Live => ({
    callId,
    direction,
    resumeToken: null,
    pc: null,
    stream: null,
    pendingCandidates: [],
    stopTone: null,
    timers: [],
    statsTimer: null,
    lastStats: null,
    restartTimer: null,
    failTimer: null,
    iceServers: [],
  });

  /** Shows an incoming call and rings. The microphone stays closed until Accept. */
  const ringHere = useCallback(
    (incoming: {
      callId: string;
      conversationId: string;
      caller: PersonView;
      ringUntil: number;
    }) => {
      const live = newLive('incoming', incoming.callId);
      liveRef.current = live;
      live.stopTone = ringtone();
      // The server ends an unanswered call; this only covers a lost connection.
      live.timers.push(
        window.setTimeout(
          () => liveRef.current === live && ended('MISSED', endText('MISSED', false, '')),
          Math.max(5000, incoming.ringUntil - Date.now()) + 15_000,
        ),
      );
      show({
        callId: incoming.callId,
        conversationId: incoming.conversationId,
        direction: 'incoming',
        peer: incoming.caller,
        phase: 'incoming',
        connectedAt: null,
        muted: false,
        quality: null,
        peerAway: false,
        minimized: false,
        endReason: null,
        endState: null,
        answeredElsewhere: false,
      });
    },
    [ended, show],
  );

  const iceConfig = useCallback(async (): Promise<IceConfig | null> => {
    const result = await api<IceConfig>('messenger/calls/config');
    return result.ok ? result.data : null;
  }, []);

  // ─── the call socket ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!enabled || !realtimeOrigin) return;
    let stopped = false;
    let socket: Socket | null = null;
    void (async () => {
      // Calls are offered only to a signed-in person where the API has them switched on.
      const config = await iceConfig();
      if (stopped || !config) return;
      socket = io(realtimeOrigin, {
        path: socketPath,
        transports: ['websocket'],
        reconnectionDelay: 1000,
        reconnectionDelayMax: 10_000,
        timeout: 10_000,
        auth: (send) => {
          void api<{ ticket: string }>('messenger/socket-tickets', { body: {} }).then((result) =>
            send(result.ok ? { ticket: result.data.ticket, purpose: 'calls' } : {}),
          );
        },
      });
      socketRef.current = socket;

      socket.on('ready', () => {
        setAvailable(true);
        // A reconnected socket takes its call back; the server binds the call to it again.
        const live = liveRef.current;
        if (live?.callId && live.resumeToken)
          void emit('call.resume', { callId: live.callId, token: live.resumeToken }).then((ack) => {
            if (liveRef.current !== live) return;
            if (!ack.ok) ended('ERROR', 'The connection was lost and the call ended.');
            else if (
              live.pc &&
              live.direction === 'outgoing' &&
              live.pc.connectionState !== 'connected'
            )
              live.pc.restartIce();
          });
      });
      socket.on('disconnect', (reason) => {
        if (stopped) return;
        if (reason === 'io server disconnect')
          void api('messenger/profile').then((result) => {
            if (stopped) return;
            if (!result.ok && result.status === 401) {
              // Signed out: no calls on this page any more.
              release();
              patch(null);
              setAvailable(false);
              socket?.close();
              return;
            }
            window.setTimeout(() => !stopped && socket?.connect(), 2000);
          });
      });

      socket.on(
        'call.incoming',
        (incoming: {
          callId: string;
          conversationId: string;
          caller: PersonView;
          ringUntil: number;
        }) => {
          // Already in a call, or already showing this one (a replay after reconnecting).
          if (liveRef.current || viewRef.current?.callId === incoming.callId) return;
          if (viewRef.current && viewRef.current.phase !== 'ended') return;
          ringHere(incoming);
        },
      );

      socket.on('call.taken', ({ callId, socketId }: { callId: string; socketId: string }) => {
        if (viewRef.current?.callId !== callId || socketId === socket?.id) return;
        ended('ENDED', 'Answered on another device', { answeredElsewhere: true });
      });

      socket.on('call.accepted', ({ callId }: { callId: string }) => {
        const live = liveRef.current;
        if (!live || live.callId !== callId || live.direction !== 'outgoing') return;
        live.stopTone?.();
        live.stopTone = null;
        patch({ phase: 'connecting' });
        connect();
      });

      socket.on('call.signal', (payload: { callId: string; signal: Signal }) => {
        void onSignal(payload);
      });

      socket.on('call.state', ({ callId, state }: { callId: string; state: string }) => {
        if (viewRef.current?.callId !== callId) return;
        if (state === 'RECONNECTING' || state === 'PEER_AWAY') patch({ peerAway: true });
        if (state === 'PEER_BACK' || state === 'CONNECTED') patch({ peerAway: false });
      });

      socket.on(
        'call.ended',
        ({ callId, state }: { callId: string; state: EndState; durationMs: number }) => {
          const current = viewRef.current;
          if (current?.callId !== callId || current.phase === 'ended') return;
          ended(state, endText(state, current.direction === 'outgoing', current.peer.displayName));
        },
      );

      socket.on('session.ended', () => {
        release();
        patch(null);
      });
    })();
    return () => {
      stopped = true;
      setAvailable(false);
      release();
      socket?.close();
      socketRef.current = null;
    };
  }, [
    connect,
    emit,
    enabled,
    ended,
    iceConfig,
    onSignal,
    patch,
    realtimeOrigin,
    release,
    ringHere,
  ]);

  // Device changes: a headset plugged in or out, a Bluetooth device connected.
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!available || !media?.addEventListener) return;
    const onChange = () => void refreshDevices();
    media.addEventListener('devicechange', onChange);
    return () => media.removeEventListener('devicechange', onChange);
  }, [available, refreshDevices]);

  // Leaving or reloading the page ends the call; ask first while one is going on.
  const inCall = view !== null && view.phase !== 'ended' && view.phase !== 'incoming';
  useEffect(() => {
    if (!inCall) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const hangUp = () => {
      const callId = liveRef.current?.callId;
      if (callId) socketRef.current?.emit('call.leave', { callId });
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('pagehide', hangUp);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('pagehide', hangUp);
    };
  }, [inCall]);

  // ─── actions ───────────────────────────────────────────────────────────────────────────
  const start = useCallback(
    (conversationId: string, peer: PersonView) => {
      if (liveRef.current || (viewRef.current && viewRef.current.phase !== 'ended')) {
        patch({ minimized: false });
        return;
      }
      const live = newLive('outgoing', null);
      liveRef.current = live;
      show({
        callId: null,
        conversationId,
        direction: 'outgoing',
        peer,
        phase: 'starting',
        connectedAt: null,
        muted: false,
        quality: null,
        peerAway: false,
        minimized: false,
        endReason: null,
        endState: null,
        answeredElsewhere: false,
      });
      void (async () => {
        const config = await iceConfig();
        if (liveRef.current !== live) return;
        if (!config) return ended('ERROR', 'Calls aren’t available right now. Try again soon.');
        live.iceServers = config.iceServers;
        // The microphone first, so a refused one never rings the other person.
        const mic = await openMicrophone(devicesRef.current.input);
        if (liveRef.current !== live) {
          if ('stream' in mic) for (const track of mic.stream.getTracks()) track.stop();
          return;
        }
        if ('problem' in mic) return ended('ERROR', mic.problem);
        await attachStream(mic.stream);
        const ack = await emit('call.invite', { conversationId });
        if (liveRef.current !== live) {
          if (ack.ok && typeof ack.callId === 'string')
            void emit('call.leave', { callId: ack.callId });
          return;
        }
        if (!ack.ok) return ended('ERROR', refusal(ack));
        const callId = String(ack.callId);
        live.callId = callId;
        patch({ callId });
        if (ack.state === 'MISSED')
          return ended('MISSED', `${peer.displayName} isn’t available right now`);
        if (ack.state === 'BUSY') return ended('BUSY', endText('BUSY', true, peer.displayName));
        if (ack.state === 'GLARE') {
          // They are calling at the same moment: their call is the one that rings here.
          release();
          viewRef.current = null;
          ringHere({
            callId,
            conversationId,
            caller: peer,
            ringUntil: Date.now() + (config.ringSeconds ?? 45) * 1000,
          });
          return;
        }
        live.resumeToken = String(ack.resumeToken);
        live.stopTone = ringback();
        patch({ phase: 'ringing' });
        live.timers.push(
          window.setTimeout(
            () =>
              liveRef.current === live &&
              ended('MISSED', endText('MISSED', true, peer.displayName)),
            Math.max(5000, Number(ack.ringUntil) - Date.now()) + 15_000,
          ),
        );
      })();
    },
    [emit, ended, iceConfig, patch, release, show, attachStream, ringHere],
  );

  const accept = useCallback(() => {
    const live = liveRef.current;
    const current = viewRef.current;
    if (!live || !current?.callId || live.direction !== 'incoming' || current.phase !== 'incoming')
      return;
    // The ringtone stops at once; the microphone opens only now.
    live.stopTone?.();
    live.stopTone = null;
    patch({ phase: 'accepting' });
    void (async () => {
      const config = await iceConfig();
      if (liveRef.current !== live) return;
      if (!config) {
        void emit('call.leave', { callId: current.callId });
        return ended('ERROR', 'Calls aren’t available right now. Try again soon.');
      }
      live.iceServers = config.iceServers;
      const mic = await openMicrophone(devicesRef.current.input);
      if (liveRef.current !== live) {
        if ('stream' in mic) for (const track of mic.stream.getTracks()) track.stop();
        return;
      }
      if ('problem' in mic) {
        void emit('call.leave', { callId: current.callId });
        return ended('ERROR', mic.problem);
      }
      await attachStream(mic.stream);
      const ack = await emit('call.accept', { callId: current.callId });
      if (liveRef.current !== live) return;
      if (!ack.ok) return ended('ERROR', refusal(ack));
      live.resumeToken = String(ack.resumeToken);
      patch({ phase: 'connecting' });
      // The callee is ready for the caller's offer.
      connect();
    })();
  }, [connect, emit, ended, iceConfig, patch, attachStream]);

  const leave = useCallback(() => {
    const current = viewRef.current;
    const live = liveRef.current;
    if (!current || current.phase === 'ended') return patch(null);
    const callId = live?.callId ?? current.callId;
    if (callId) void emit('call.leave', { callId });
    const outgoing = current.direction === 'outgoing';
    const state: EndState =
      current.phase === 'incoming'
        ? 'DECLINED'
        : current.connectedAt
          ? 'ENDED'
          : outgoing
            ? 'CANCELLED'
            : 'ENDED';
    ended(state, endText(state, outgoing, current.peer.displayName));
  }, [emit, ended, patch]);

  const toggleMute = useCallback(() => {
    const track = liveRef.current?.stream?.getAudioTracks()[0];
    const muted = !viewRef.current?.muted;
    if (track) track.enabled = !muted;
    patch({ muted });
  }, [patch]);

  const chooseInput = useCallback(
    (deviceId: string) => {
      setDevices((current) => ({ ...current, input: deviceId }));
      if (!liveRef.current?.stream) return;
      void openMicrophone(deviceId).then((result) => {
        if ('stream' in result) void attachStream(result.stream);
      });
    },
    [attachStream],
  );

  const chooseOutput = useCallback((deviceId: string) => {
    setDevices((current) => ({ ...current, output: deviceId }));
    const audio = audioRef.current;
    if (audio && typeof audio.setSinkId === 'function')
      void audio.setSinkId(deviceId).catch(() => {});
  }, []);

  const setMinimized = useCallback((minimized: boolean) => patch({ minimized }), [patch]);
  const dismiss = useCallback(() => {
    if (viewRef.current?.phase === 'ended') patch(null);
  }, [patch]);

  const value = useMemo<CallsApi>(
    () => ({
      available,
      view,
      devices,
      start,
      accept,
      leave,
      toggleMute,
      setMinimized,
      chooseInput,
      chooseOutput,
      dismiss,
    }),
    [
      available,
      view,
      devices,
      start,
      accept,
      leave,
      toggleMute,
      setMinimized,
      chooseInput,
      chooseOutput,
      dismiss,
    ],
  );

  return (
    <CallsContext.Provider value={value}>
      {children}
      {/* The other person's voice. Always in the page, so the speaker choice applies. */}
      <audio ref={audioRef} autoPlay hidden data-testid="call-audio" />
      {view ? <CallPanel calls={value} view={view} /> : null}
    </CallsContext.Provider>
  );
}
