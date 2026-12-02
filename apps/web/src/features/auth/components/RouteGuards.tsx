import { Navigate, Outlet, useLocation } from 'react-router';
import { FullPageError } from '@/components/ui/FullPageError';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { useMe, useRedirectTarget } from '../hooks';

/**
 * Shared session check. A failed check (server down, network error) is not the same as being
 * signed out, so it shows an error with a retry instead of redirecting.
 */
function useSessionGate() {
  const { data: user, isPending, isError, refetch, isRefetching } = useMe();
  if (isPending) return { view: <FullPageSpinner /> };
  if (isError && user === undefined) {
    return {
      view: <FullPageError onRetry={() => void refetch()} retrying={isRefetching} />,
    };
  }
  return { user: user ?? null };
}

/** Renders child routes only for signed-in users; otherwise redirects to sign-in. */
export function ProtectedRoute() {
  const gate = useSessionGate();
  const location = useLocation();

  if (gate.view) return gate.view;
  if (!gate.user) return <Navigate to="/signin" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Sign-in / sign-up pages: signed-in users are sent on to the application. */
export function PublicOnlyRoute() {
  const gate = useSessionGate();
  const target = useRedirectTarget();

  if (gate.view) return gate.view;
  if (gate.user) return <Navigate to={target} replace />;
  return <Outlet />;
}
