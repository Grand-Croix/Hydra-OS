import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';

import { signOut } from '@repo/auth/client';

/** Signs out, drops each cached response of the session, and opens the login page. */
export function useSignOutToLogin() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (search?: { ssoEmail: string }) =>
    signOut({
      fetchOptions: {
        onSuccess: () => {
          queryClient.clear();
          navigate({ to: '/auth/login', ...(search ? { search } : {}) });
        },
      },
    });
}
