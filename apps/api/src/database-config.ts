export function readDatabaseUrl(env: Record<string, string | undefined>): string | undefined {
  const raw = env.DATABASE_URL;
  if (!raw) {
    if (env.NEON_BRANCH || env.NEON_BRANCH_ID || env.NODE_ENV === 'production') {
      throw new Error('DATABASE_URL is required for this API environment');
    }
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('Invalid DATABASE_URL');
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    !url.pathname ||
    url.pathname === '/' ||
    url.hash
  ) {
    throw new Error('Invalid DATABASE_URL');
  }

  if (url.hostname.endsWith('.neon.tech')) {
    if (!['require', 'verify-full'].includes(url.searchParams.get('sslmode') ?? '')) {
      throw new Error('Neon DATABASE_URL requires verified TLS');
    }
    // Keep certificate and hostname verification explicit across pg major versions.
    url.searchParams.set('sslmode', 'verify-full');
  }

  return url.toString();
}
