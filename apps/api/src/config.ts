export interface ApiConfig {
  readonly port: number;
  readonly host: '127.0.0.1';
  readonly webOrigin: string;
}

export function readApiConfig(env: Record<string, string | undefined>): ApiConfig {
  const rawPort = env.PLATFORM_API_PORT ?? '4100';
  if (!/^[0-9]+$/.test(rawPort)) throw new Error('Invalid PLATFORM_API_PORT');
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('Invalid PLATFORM_API_PORT');
  }
  const webOrigin = env.PLATFORM_WEB_ORIGIN ?? 'http://127.0.0.1:3000';
  let parsed: URL;
  try {
    parsed = new URL(webOrigin);
  } catch {
    throw new Error('Invalid PLATFORM_WEB_ORIGIN');
  }
  if (
    parsed.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(parsed.hostname) ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    parsed.username ||
    parsed.password
  ) {
    throw new Error('PLATFORM_WEB_ORIGIN must be a loopback HTTP origin');
  }
  return { port, host: '127.0.0.1', webOrigin: parsed.origin };
}
