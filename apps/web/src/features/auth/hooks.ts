import type { PublicUser } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { authApi } from './api';

export const meQueryKey = ['auth', 'me'] as const;

/** Current session. `data === null` means signed out. */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => authApi.me(signal),
    staleTime: 5 * 60_000,
  });
}

/**
 * Where to go after signing in: the protected page the user was sent away from
 * (stored by ProtectedRoute), or the home page. Only in-app paths are accepted.
 */
export function useRedirectTarget(): string {
  const { state } = useLocation();
  const from: unknown = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
}

function useOnAuthenticated() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const target = useRedirectTarget();
  return (user: PublicUser) => {
    queryClient.setQueryData(meQueryKey, user);
    navigate(target, { replace: true });
  };
}

export function useSignUp() {
  const onSuccess = useOnAuthenticated();
  return useMutation({ mutationFn: authApi.signUp, onSuccess });
}

export function useSignIn() {
  const onSuccess = useOnAuthenticated();
  return useMutation({ mutationFn: authApi.signIn, onSuccess });
}

/**
 * Only drops local state once the server has revoked the session. If the request fails, the
 * user stays signed in and sees an error: the refresh cookie is httpOnly and lives for days,
 * so pretending to be signed out would leave the session usable on this device.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: authApi.logout,
    onSuccess: () => {
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      navigate('/signin', { replace: true });
    },
  });
}
