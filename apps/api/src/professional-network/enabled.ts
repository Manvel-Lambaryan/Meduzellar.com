/**
 * B-03a is authorized for development only (owner 2026-12-08). Off unless asked for; asked for
 * in production, this throws and the module stays off (server.ts).
 */
export function professionalProfileEnabled(
  env: Record<string, string | undefined>,
  identityEnabled: boolean,
): boolean {
  if (env.PROFESSIONAL_PROFILE_ENABLED !== '1') return false;
  if (env.NODE_ENV === 'production') {
    throw new Error('Professional profiles are not authorized in production');
  }
  if (!identityEnabled) throw new Error('Professional profiles require Identity');
  return true;
}
