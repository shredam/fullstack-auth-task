import type { PublicUser } from '@app/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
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

function useOnAuthenticated() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (user: PublicUser) => {
    queryClient.setQueryData(meQueryKey, user);
    navigate('/', { replace: true });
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

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: authApi.logout,
    // Even if the request fails, drop local state: cookies are httpOnly and will expire.
    onSettled: () => {
      queryClient.clear();
      queryClient.setQueryData(meQueryKey, null);
      navigate('/signin', { replace: true });
    },
  });
}
