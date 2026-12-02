import { Navigate, Outlet, useLocation } from 'react-router';
import { FullPageError } from '@/components/ui/FullPageError';
import { FullPageSpinner } from '@/components/ui/Spinner';
import { ApiError } from '@/lib/api';
import { useMe, useRedirectTarget } from '../hooks';

/**
 * Shared session check. A failed check (server down, network error, rate limited) is not the same
 * as being signed out, so it shows an error with a retry instead of redirecting.
 */
function useSessionGate() {
  const { data: user, isPending, isError, error, refetch, isRefetching } = useMe();
  if (isPending) return { view: <FullPageSpinner /> };
  if (isError && user === undefined) {
    const rateLimited = error instanceof ApiError && error.status === 429;
    return {
      view: (
        <FullPageError
          onRetry={() => void refetch()}
          retrying={isRefetching}
          {...(rateLimited && { title: 'Too many requests', message: error.message })}
        />
      ),
    };
  }
  return { user: user ?? null };
}

/** Renders child routes only for signed-in users; otherwise redirects to sign-in. */
export function ProtectedRoute() {
  const gate = useSessionGate();
  const { pathname, search, hash } = useLocation();

  if (gate.view) return gate.view;
  if (!gate.user) {
    return <Navigate to="/signin" replace state={{ from: `${pathname}${search}${hash}` }} />;
  }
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
