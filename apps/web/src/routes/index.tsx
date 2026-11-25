import { useSession } from '@repo/auth/client';
import { createFileRoute, Navigate } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { ORGANIZATIONS_QUERY } from '~/hooks/organizations-query';
import { activeOrganizationIdOf } from '~/hooks/use-active-organization-id';
import { tsr } from '~/lib/api';
import { getLandingRoute } from '~/lib/landing-route';

export const Route = createFileRoute('/')({
  component: IndexRedirect,
});

function IndexRedirect() {
  const { data: session, isPending: sessionPending } = useSession();
  const activeOrgId = activeOrganizationIdOf(session);

  const { data: organizations, isPending: orgsPending } = tsr.listOrganizations.useQuery({
    ...ORGANIZATIONS_QUERY,
    enabled: !!session,
  });

  const orgsList = organizations?.body?.data;
  const fallbackOrg = orgsList?.find((org) => org.isDefaultOrg) ?? orgsList?.[0];
  const activeOrg = orgsList?.find((org) => org.id === activeOrgId) ?? fallbackOrg;

  if (sessionPending || (session && orgsPending)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/inventory" />;
  }

  return <Navigate to={getLandingRoute(activeOrg?.tenantType)} />;
}
