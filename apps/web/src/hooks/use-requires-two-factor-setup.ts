import { authClient } from '@repo/auth/client';
import { useQuery } from '@tanstack/react-query';

/** The minimal shape this gate needs from `useSession()`'s `data` — not the full inferred session. */
export interface TwoFactorGateSession {
  user: {
    id: string;
    twoFactorEnabled?: boolean | null;
  };
}

async function hasPasswordCredential(): Promise<boolean> {
  const { data, error } = await authClient.listAccounts();
  if (error) throw new Error(error.message || 'Failed to list linked accounts');
  return (data ?? []).some((account) => account.providerId === 'credential');
}

/** Forces /auth/setup-two-factor only for members who hold a password to confirm there; SSO
 *  JIT-provisioned members get none (docs/sso.md "Required mode") and would be stuck forever. */
export function useRequiresTwoFactorSetup(
  session: TwoFactorGateSession | null | undefined,
  mandatoryTwoFactorBypassed: boolean,
): { requiresSetup: boolean; isPending: boolean } {
  const missingTwoFactor = !!session && !mandatoryTwoFactorBypassed && !session.user.twoFactorEnabled;

  const {
    data: hasPassword,
    isPending,
    isError,
  } = useQuery({
    queryKey: ['account-has-password-credential', session?.user.id ?? null],
    queryFn: hasPasswordCredential,
    enabled: missingTwoFactor,
  });

  if (!missingTwoFactor) return { requiresSetup: false, isPending: false };
  if (isPending) return { requiresSetup: false, isPending: true };
  // Fail closed on a lookup error: keep enforcing the pre-fix behavior rather than silently exempting someone.
  return { requiresSetup: isError ? true : (hasPassword ?? true), isPending: false };
}
