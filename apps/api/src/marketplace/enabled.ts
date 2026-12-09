/**
 * Marketplace is off unless asked for. In production (owner authorization 2026-12-08) it starts
 * only with private Blob storage and a list of who may sell, or `*` for every active User account.
 */
export function marketplaceEnabled(
  env: Record<string, string | undefined>,
  identityEnabled: boolean,
): boolean {
  if (env.MARKETPLACE_ENABLED !== '1') return false;
  if (!identityEnabled) throw new Error('Marketplace requires Identity');
  if (env.NODE_ENV === 'production') {
    if (!env.BLOB_READ_WRITE_TOKEN) throw new Error('Marketplace needs Blob storage in production');
    if (
      env.MARKETPLACE_SELLER_IDS?.trim() !== '*' &&
      !accountIds(env.MARKETPLACE_SELLER_IDS).size
    ) {
      throw new Error('Marketplace needs a seller list in production');
    }
  }
  return true;
}

/** Comma-separated account ids. Anything malformed is ignored. */
export function accountIds(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? '')
      .split(',')
      .map((id) => id.trim().toLowerCase())
      .filter((id) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)),
  );
}
