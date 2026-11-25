import { signOut, useSession } from '@repo/auth/client';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute, Link, Navigate, useNavigate } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';
import { useRequiresTwoFactorSetup } from '~/hooks/use-requires-two-factor-setup';
import { acceptInvitationPath } from '~/lib/accept-invitation';
import { tsr } from '~/lib/api';
import { BRAND, BRAND_NAME } from '~/lib/branding';
import { isLocalSimulationEnabled } from '~/lib/env';

const searchSchema = z.object({
  email: z.string().optional(),
});

export const Route = createFileRoute('/accept-invitation/$invitationId')({
  validateSearch: searchSchema,
  component: AcceptInvitationPage,
});

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center p-4">
      <div className="w-full max-w-lg space-y-6">
        <BRAND.Logo className="mx-auto h-8 w-auto" />
        {children}
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center">
      <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
    </div>
  );
}

export function AcceptInvitationPage() {
  const { invitationId } = Route.useParams();
  const { email: invitedEmail } = Route.useSearch();
  const { data: session, isPending: sessionPending, refetch: refetchSession } = useSession();
  const twoFactorSetupGate = useRequiresTwoFactorSetup(session, import.meta.env.DEV || isLocalSimulationEnabled());
  const navigate = useNavigate();
  const api = tsr.useQueryClient();
  const [busy, setBusy] = useState<'accept' | 'decline' | 'sign-out' | null>(null);

  const { data: invitations, isPending: invitationsPending } = tsr.listMyInvitations.useQuery({
    queryKey: ['my-invitations'],
    queryData: { query: { pageSize: 100 } },
    enabled: !!session,
  });
  const { mutateAsync: acceptInvitation } = tsr.acceptMyInvitation.useMutation();
  const { mutateAsync: setActiveOrganization } = tsr.setActiveOrganization.useMutation();
  const { mutateAsync: rejectInvitation } = tsr.rejectMyInvitation.useMutation({
    meta: { successMessage: 'Invitation declined' },
  });

  const returnPath = acceptInvitationPath(invitationId);

  if (sessionPending) return <Spinner />;

  if (!session) {
    const authSearch = invitedEmail ? { redirect: returnPath, email: invitedEmail } : { redirect: returnPath };
    return (
      <Shell>
        <Card>
          <CardHeader className="text-center">
            <CardTitle>You&apos;ve been invited to join a team on {BRAND_NAME}</CardTitle>
            <CardDescription>
              {invitedEmail
                ? `Create an account with ${invitedEmail} to accept your invitation, or sign in if you already have one.`
                : 'Create an account with the email address that received the invitation, or sign in if you already have one.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Button asChild>
              <Link to="/auth/signup" search={authSearch}>
                Create account
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/auth/login" search={authSearch}>
                I already have an account
              </Link>
            </Button>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  if (twoFactorSetupGate.isPending) return <Spinner />;

  if (twoFactorSetupGate.requiresSetup) {
    return <Navigate to="/auth/setup-two-factor" search={{ redirect: returnPath }} />;
  }

  if (invitationsPending) return <Spinner />;

  const invitation =
    invitations?.status === 200 ? invitations.body.data.find((candidate) => candidate.id === invitationId) : undefined;

  if (!invitation) {
    const signedInEmail = session.user.email;
    const wrongAccount = !!invitedEmail && invitedEmail.trim().toLowerCase() !== signedInEmail.trim().toLowerCase();

    const handleSignOut = () => {
      setBusy('sign-out');
      void signOut({
        fetchOptions: {
          onSuccess: () => {
            api.clear();
            setBusy(null);
          },
          onError: () => setBusy(null),
        },
      });
    };

    return (
      <Shell>
        <Card>
          <CardHeader className="text-center">
            <CardTitle>
              {wrongAccount ? 'This invitation is for a different account' : 'Invitation unavailable'}
            </CardTitle>
            <CardDescription>
              {wrongAccount
                ? `This invitation was sent to ${invitedEmail}, but you're signed in as ${signedInEmail}. Sign out, then use the invited email address to accept it.`
                : `There is no pending invitation at this link for ${signedInEmail}. It may have been sent to a different email address, or it has expired, been canceled or already been accepted. Ask the person who invited you to send a new one.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {wrongAccount ? (
              <>
                <Button onClick={handleSignOut} disabled={busy !== null}>
                  {busy === 'sign-out' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sign out'}
                </Button>
                <Button asChild variant="outline">
                  <Link to="/">Continue to {BRAND_NAME}</Link>
                </Button>
              </>
            ) : (
              <>
                <Button asChild>
                  <Link to="/">Continue to {BRAND_NAME}</Link>
                </Button>
                <Button variant="outline" onClick={handleSignOut} disabled={busy !== null}>
                  {busy === 'sign-out' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Use a different account'}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const handleAccept = async () => {
    setBusy('accept');
    try {
      await acceptInvitation({ params: { invitationId }, body: {} });
      await setActiveOrganization({ params: { id: invitation.organizationId }, body: {} });
      // Session must reflect the new activeOrganizationId before navigating, or the _app gate bounces.
      await refetchSession();
      await api.refetchQueries({ queryKey: ['organizations'] });
      void api.invalidateQueries({ queryKey: ['my-invitations'] });
      void navigate({ to: '/' });
    } catch (err) {
      console.error('Failed to accept invitation:', err);
      setBusy(null);
    }
  };

  const handleDecline = async () => {
    setBusy('decline');
    try {
      await rejectInvitation({ params: { invitationId }, body: {} });
      void api.invalidateQueries({ queryKey: ['my-invitations'] });
      void navigate({ to: '/' });
    } catch (err) {
      console.error('Failed to decline invitation:', err);
      setBusy(null);
    }
  };

  return (
    <Shell>
      <Card>
        <CardHeader className="text-center">
          <CardTitle>Join {invitation.organizationName}</CardTitle>
          <CardDescription>
            You&apos;ve been invited to join {invitation.organizationName} on {BRAND_NAME} as{' '}
            <span className="capitalize">{invitation.role}</span>.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          <Button variant="outline" onClick={handleDecline} disabled={busy !== null}>
            {busy === 'decline' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Decline'}
          </Button>
          <Button onClick={handleAccept} disabled={busy !== null}>
            {busy === 'accept' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Accept invitation'}
          </Button>
        </CardContent>
      </Card>
    </Shell>
  );
}
