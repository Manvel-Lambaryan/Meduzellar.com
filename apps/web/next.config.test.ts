import type { NextConfig } from 'next';

type Redirect = Awaited<ReturnType<NonNullable<NextConfig['redirects']>>>[number];

async function loadConfig(nodeEnv: string): Promise<NextConfig> {
  const previous = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: nodeEnv });
  try {
    let config: NextConfig | undefined;
    await jest.isolateModulesAsync(async () => {
      config = (await import('./next.config')).default;
    });
    return config!;
  } finally {
    Object.assign(process.env, { NODE_ENV: previous });
  }
}

// Next.js matches a `has` host value as a whole-string regular expression.
function matchesHost(rule: Redirect, host: string): boolean {
  const condition = rule.has?.find((entry) => entry.type === 'host');
  return !!condition?.value && new RegExp(`^(?:${condition.value})$`).test(host);
}

describe('development loopback origin (Google sign-in needs http://localhost)', () => {
  it('sends 127.0.0.1 and [::1] to the same path on localhost, and leaves localhost alone', async () => {
    const [rule] = (await (await loadConfig('development')).redirects!()) as Redirect[];
    expect(rule).toMatchObject({
      source: '/:path*',
      destination: 'http://localhost:3000/:path*',
      permanent: false,
    });
    expect(matchesHost(rule!, '127.0.0.1')).toBe(true);
    expect(matchesHost(rule!, '[::1]')).toBe(true);
    expect(matchesHost(rule!, 'localhost')).toBe(false);
    expect(matchesHost(rule!, '192.168.1.20')).toBe(false);
  });

  it('adds no redirect outside development', async () => {
    expect((await loadConfig('production')).redirects).toBeUndefined();
  });
});
