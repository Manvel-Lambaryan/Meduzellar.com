import { callLabel, isMissedCall, previewOf } from '../../app/chat/live/thread';
import type { ConversationView, MessageView } from '../../app/chat/live/api';
import { clock, endText, micProblem, qualityOf } from './media';

const denied = (message = 'Permission denied') => new DOMException(message, 'NotAllowedError');
const base = {
  secure: true,
  policyAllows: true,
  permission: 'prompt' as 'prompt' | 'granted' | 'denied',
};

describe('voice calls (MA-DEC-036)', () => {
  test('microphone problems are told apart', () => {
    expect(micProblem(denied(), { ...base, secure: false })).toBe('insecure');
    expect(micProblem(denied(), { ...base, policyAllows: false })).toBe('policy');
    expect(micProblem(denied('Permission denied by system'), base)).toBe('system');
    expect(micProblem(denied(), { ...base, permission: 'granted' })).toBe('system');
    expect(micProblem(denied(), { ...base, permission: 'denied' })).toBe('blocked');
    expect(micProblem(new DOMException('', 'NotFoundError'), base)).toBe('missing');
    expect(micProblem(new DOMException('', 'NotReadableError'), base)).toBe('busy');
    expect(micProblem(new TypeError('x'), base)).toBe('unsupported');
  });

  test('quality from real statistics', () => {
    expect(qualityOf({ roundTripSeconds: null, packetsReceived: 0, packetsLost: 0 })).toBeNull();
    expect(qualityOf({ roundTripSeconds: 0.05, packetsReceived: 100, packetsLost: 0 })).toBe(
      'good',
    );
    expect(qualityOf({ roundTripSeconds: 0.4, packetsReceived: 100, packetsLost: 3 })).toBe('fair');
    expect(qualityOf({ roundTripSeconds: 0.05, packetsReceived: 80, packetsLost: 20 })).toBe(
      'poor',
    );
  });

  test('timer and end texts', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(65_400)).toBe('1:05');
    expect(clock(3_725_000)).toBe('1:02:05');
    expect(endText('DECLINED', true, 'Ani')).toBe('Ani declined the call');
    expect(endText('MISSED', false, 'Ani')).toBe('Missed call');
    expect(endText('BUSY', true, 'Ani')).toBe('Ani is on another call');
  });

  test('call history labels from each side', () => {
    const done = { callId: 'c', status: 'ENDED' as const, durationMs: 83_000 };
    expect(callLabel(done, true)).toBe('Outgoing voice call · 1:23');
    expect(callLabel(done, false)).toBe('Incoming voice call · 1:23');
    const missed = { ...done, status: 'MISSED' as const, durationMs: 0 };
    expect(callLabel(missed, true)).toBe('Outgoing voice call · No answer');
    expect(callLabel(missed, false)).toBe('Missed voice call');
    expect(isMissedCall(missed, false)).toBe(true);
    expect(isMissedCall(missed, true)).toBe(false);
    expect(callLabel({ ...done, status: 'DECLINED' }, false)).toBe('Declined voice call');
    expect(callLabel({ ...done, status: 'CANCELLED' }, true)).toBe('Cancelled voice call');
  });

  test('the conversation list previews the last call', () => {
    const message = {
      kind: 'call',
      state: 'VISIBLE',
      mine: false,
      text: null,
      voice: null,
      call: { callId: 'c', status: 'MISSED', durationMs: 0 },
    } as unknown as MessageView;
    expect(previewOf({ lastMessage: message } as unknown as ConversationView)).toContain(
      'Missed voice call',
    );
  });
});
