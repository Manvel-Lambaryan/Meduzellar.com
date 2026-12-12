import { createHmac } from 'node:crypto';
import { iceServersFor, readCallsConfig } from './calls';
import { schemas } from './rules';

describe('voice calls (MA-DEC-036)', () => {
  test('production never offers calls; development can switch them off', () => {
    expect(readCallsConfig({}, true)).toBeNull();
    expect(readCallsConfig({ MESSENGER_TURN_URLS: 'turn:x' }, true)).toBeNull();
    expect(readCallsConfig({ MESSENGER_CALLS: '0' }, false)).toBeNull();
    expect(readCallsConfig({}, false)?.stunUrls).toEqual(['stun:stun.l.google.com:19302']);
    expect(readCallsConfig({ MESSENGER_STUN_URLS: 'none' }, false)?.stunUrls).toEqual([]);
  });

  test('TURN needs a long shared secret', () => {
    expect(() => readCallsConfig({ MESSENGER_TURN_URLS: 'turn:turn.test:3478' }, false)).toThrow(
      /MESSENGER_TURN_SECRET/,
    );
    expect(() =>
      readCallsConfig(
        { MESSENGER_TURN_URLS: 'turn:turn.test:3478', MESSENGER_TURN_SECRET: 'short' },
        false,
      ),
    ).toThrow();
  });

  test('TURN credentials are short-lived coturn REST credentials', () => {
    const secret = 'x'.repeat(40);
    const config = readCallsConfig(
      {
        MESSENGER_STUN_URLS: 'none',
        MESSENGER_TURN_URLS: 'turn:turn.test:3478?transport=udp',
        MESSENGER_TURN_SECRET: secret,
      },
      false,
    )!;
    const now = 1_800_000_000_000;
    const [turn] = iceServersFor(config, 'account-1', now);
    expect(turn?.username).toBe(`${now / 1000 + 3600}:account-1`);
    expect(turn?.credential).toBe(
      createHmac('sha1', secret).update(turn!.username!).digest('base64'),
    );
    // The secret itself never leaves the server.
    expect(JSON.stringify(turn)).not.toContain(secret);
  });

  test('signaling accepts only bounded SDP and ICE', () => {
    const callId = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const offer = { kind: 'description', description: { type: 'offer', sdp: 'v=0' } };
    expect(schemas.callSignal.safeParse({ callId, signal: offer }).success).toBe(true);
    expect(
      schemas.callSignal.safeParse({
        callId,
        signal: { kind: 'description', description: { type: 'offer', sdp: 'x'.repeat(6001) } },
      }).success,
    ).toBe(false);
    expect(
      schemas.callSignal.safeParse({
        callId,
        signal: { kind: 'description', description: { type: 'rollback', sdp: '' } },
      }).success,
    ).toBe(false);
    expect(
      schemas.callSignal.safeParse({ callId, signal: { kind: 'candidate', candidate: null } })
        .success,
    ).toBe(true);
    expect(schemas.callSignal.safeParse({ callId: 'nope', signal: offer }).success).toBe(false);
    expect(
      schemas.callSignal.safeParse({ callId, signal: { kind: 'audio', data: 'AAAA' } }).success,
    ).toBe(false);
  });
});
