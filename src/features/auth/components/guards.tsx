import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AccessDenied } from '@/shared/ui';
import { useSession } from '../api/auth';
import { can, type Action } from '../model/permissions';

/** UX only: sends signed-out users to /login and keeps where they were going. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const current = useSession();
  const location = useLocation();
  if (!current) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return children;
}

/** Shows the access-denied state (never a silent redirect) when the role can't do `action`. */
export function RequirePermission({ action, children }: { action: Action; children: ReactNode }) {
  const current = useSession();
  return can(current?.user.role, action) ? children : <AccessDenied />;
}

export function Can({ action, children }: { action: Action; children: ReactNode }) {
  const current = useSession();
  return can(current?.user.role, action) ? children : null;
}
