/**
 * B-03a is authorized for development only (owner 2026-12-08). Off unless asked for, and the
 * API refuses to start with it in production.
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
