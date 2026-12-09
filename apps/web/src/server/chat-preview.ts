/**
 * The Chat preview (development fixtures, no messaging backend) is not part of any production
 * authorization: on Vercel production `/chat` answers 404 and sign-in keeps its existing
 * "You're all set" screen. Everywhere else (local development, preview deployments, e2e) it is on.
 */
export function chatPreviewEnabled(): boolean {
  return process.env.VERCEL_ENV !== 'production';
}
