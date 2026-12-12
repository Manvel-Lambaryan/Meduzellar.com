import { realtimeConnectSource, realtimeOrigin } from './realtime-origin';

describe('realtime origin', () => {
  it('uses a loopback API origin when none is named', () => {
    expect(realtimeOrigin({})).toBe('http://127.0.0.1:4100');
    expect(realtimeOrigin({ MEDUZELLAR_API_ORIGIN: 'http://127.0.0.1:4101' })).toBe(
      'http://127.0.0.1:4101',
    );
  });

  it('never guesses a hosted origin: a hosted API gets no socket unless one is named', () => {
    expect(realtimeOrigin({ MEDUZELLAR_API_ORIGIN: 'https://api.example.com' })).toBeNull();
    expect(
      realtimeOrigin({
        MEDUZELLAR_API_ORIGIN: 'https://api.example.com',
        MEDUZELLAR_REALTIME_ORIGIN: 'https://rt.example.com',
      }),
    ).toBe('https://rt.example.com');
  });

  it('never names a loopback address on Vercel', () => {
    expect(realtimeOrigin({ VERCEL: '1' })).toBeNull();
    expect(realtimeConnectSource(realtimeOrigin({ VERCEL: '1' }))).toBeNull();
    expect(
      realtimeOrigin({ VERCEL: '1', MEDUZELLAR_REALTIME_ORIGIN: 'https://rt.example.com' }),
    ).toBe('https://rt.example.com');
  });

  it('can be switched off', () => {
    expect(realtimeOrigin({ MEDUZELLAR_REALTIME_ORIGIN: 'none' })).toBeNull();
  });

  it('refuses anything that is not a plain origin', () => {
    for (const value of [
      'http://rt.example.com',
      'https://rt.example.com/path',
      'javascript:alert(1)',
      "https://a.com 'unsafe-inline'",
    ])
      expect(realtimeOrigin({ MEDUZELLAR_REALTIME_ORIGIN: value })).toBeNull();
  });

  it('maps to a WebSocket connect-src', () => {
    expect(realtimeConnectSource('http://127.0.0.1:4101')).toBe('ws://127.0.0.1:4101');
    expect(realtimeConnectSource('https://rt.example.com')).toBe('wss://rt.example.com');
    expect(realtimeConnectSource(null)).toBeNull();
  });
});
