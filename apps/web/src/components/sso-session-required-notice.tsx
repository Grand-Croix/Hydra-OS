import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';

import { Button } from '@repo/ui/components/button';
import { useSignOutToLogin } from '~/hooks/use-sign-out-to-login';
import { SSO_SESSION_REQUIRED_QUERY_KEY } from '~/lib/sso-session-required';

export function useSsoSessionRefused(): boolean {
  // initial data and no stale time: the query never fetches, so no fetch result can overwrite a flag set meanwhile
  return useQuery({
    queryKey: SSO_SESSION_REQUIRED_QUERY_KEY,
    queryFn: () => false,
    initialData: false,
    staleTime: Infinity,
  }).data;
}

export function SsoSessionRequiredNotice({ email }: { email: string }) {
  const signOutToLogin = useSignOutToLogin();
  const sessionRefused = useSsoSessionRefused();

  if (!sessionRefused) return null;

  return (
    <div
      role="alert"
      className="bg-background/95 absolute inset-0 z-40 flex items-center justify-center p-6 backdrop-blur-sm"
    >
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <ShieldAlert className="text-muted-foreground h-8 w-8" />
        <p className="text-text-primary text-base font-medium">
          This organization requires sign-in through its SSO provider.
        </p>
        <p className="text-muted-foreground text-sm">
          Sign in with SSO, or select another organization in the menu at the top right.
        </p>
        <Button type="button" onClick={() => signOutToLogin({ ssoEmail: email })}>
          Sign in with SSO
        </Button>
      </div>
    </div>
  );
}
