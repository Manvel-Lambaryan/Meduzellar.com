/**
 * MA-DEC-040 Office workspaces and MA-DEC-039/040 support requests are authorized for
 * development only (owner, 2026-12-16). Off unless asked for; the API refuses to start with
 * them in production.
 */
export function workspacesEnabled(
  env: Record<string, string | undefined>,
  identityEnabled: boolean,
): boolean {
  if (env.WORKSPACES_ENABLED !== '1') return false;
  if (env.NODE_ENV === 'production') throw new Error('Workspaces are not authorized in production');
  if (!identityEnabled) throw new Error('Workspaces require Identity');
  return true;
}
