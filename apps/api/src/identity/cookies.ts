/**
 * Minimal cookie handling for identity's fixed cookie names and base64url values
 * (RFC 6265 §4.1/§5.2). Replaces the ESM-only `cookie` package, which the CommonJS test
 * toolchain cannot load.
 */
const token = /^[A-Za-z0-9_-]*$/;
const cookieName = /^(__Host-)?mz_[a-z]+$/;

/** First value per name; values that are not base64url are ignored. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header || header.length > 8192) return undefined;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    return token.test(value) ? value : undefined;
  }
  return undefined;
}

export function setCookie(
  name: string,
  value: string,
  options: { expires: Date; secure: boolean },
): string {
  if (!cookieName.test(name) || !token.test(value)) throw new Error('Invalid cookie');
  return [
    `${name}=${value}`,
    'Path=/',
    `Expires=${options.expires.toUTCString()}`,
    'HttpOnly',
    ...(options.secure ? ['Secure'] : []),
    'SameSite=Lax',
  ].join('; ');
}
