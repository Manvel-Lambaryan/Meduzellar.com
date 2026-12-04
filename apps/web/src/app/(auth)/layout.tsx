import type { ReactNode } from 'react';
import '../barev/welcome-theme.css';
import { AuthShell } from './auth-shell';

/**
 * Shared layout for /login and /register. It stays mounted while the visitor
 * moves between the two routes, so the Meduza and the glass container animate
 * across the switch instead of being replaced.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
