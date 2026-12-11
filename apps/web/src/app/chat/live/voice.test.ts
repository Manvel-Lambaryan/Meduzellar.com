import { durationText, previewOf } from './thread';
import { summarize } from './recording';
import type { ConversationView, MessageView } from './api';

describe('voice messages (MA-DEC-035)', () => {
  test('durations read as m:ss', () => {
    expect(durationText(0)).toBe('0:00');
    expect(durationText(7_400)).toBe('0:07');
    expect(durationText(102_000)).toBe('1:42');
    expect(durationText(300_000)).toBe('5:00');
  });

  test('the stored waveform has at most 64 levels, scaled to the loudest', () => {
    expect(summarize([])).toEqual([]);
    expect(summarize([0.1, 0.2])).toEqual([128, 255]);
    const long = summarize(Array.from({ length: 1000 }, (_, index) => (index % 10) / 10));
    expect(long).toHaveLength(64);
    expect(Math.max(...long)).toBe(255);
  });

  test('the conversation list shows a voice message by its length, never by text', () => {
    const message = {
      kind: 'voice',
      text: null,
      voice: { durationMs: 12_000, waveform: [], mimeType: 'audio/webm', size: 10 },
      state: 'VISIBLE',
      mine: true,
    } as unknown as MessageView;
    const conversation = { lastMessage: message } as ConversationView;
    expect(previewOf(conversation)).toBe('You: Voice message (0:12)');
    expect(previewOf({ lastMessage: { ...message, mine: false } } as ConversationView)).toBe(
      'Voice message (0:12)',
    );
  });
});
