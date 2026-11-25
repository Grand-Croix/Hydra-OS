import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { IPAM_ROLE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { withTabCounts } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Code, Pencil, Trash2, Weight } from 'lucide-react';
import { PermittedAction } from '~/components/permitted-action';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/roles/$roleId')({
  staticData: {
    breadcrumb: (data) => (isRecord(data) && typeof data.name === 'string' ? data.name : 'Role'),
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['ipam-role', params.roleId],
      queryFn: () => tsr.getIpamRole.query({ params: { id: params.roleId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: IpamRoleLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function IpamRoleLayout() {
  const { roleId } = Route.useParams();
  const { data, isPending } = tsr.getIpamRole.useQuery({
    queryKey: ['ipam-role', roleId],
    queryData: { params: { id: roleId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'IPAM Role');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">IPAM role not found.</p>;
  }

  const role = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={role.name} />}
        description={role.description}
        facts={
          <>
            <HeaderFact label="Slug" icon={Code}>
              {role.slug}
            </HeaderFact>
            <HeaderFact label="Weight" icon={Weight}>
              {role.weight}
            </HeaderFact>
          </>
        }
        actions={
          <>
            <PermittedAction resource="ipam" action="update">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="outline"
                  size="sm"
                  to="/ipam/roles/$roleId/edit"
                  params={{ roleId }}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </ButtonLink>
              )}
            </PermittedAction>
            <PermittedAction resource="ipam" action="delete">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="destructive"
                  size="sm"
                  to="/ipam/roles/$roleId/delete"
                  params={{ roleId }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ButtonLink>
              )}
            </PermittedAction>
          </>
        }
      >
        <DetailTabs
          basePath={`/ipam/roles/${roleId}`}
          tabs={withTabCounts(IPAM_ROLE_TABS, { prefixes: role.prefixCount, 'ip-ranges': role.ipRangeCount })}
        />
      </PageHeader>
      <Outlet />
    </div>
  );
}
