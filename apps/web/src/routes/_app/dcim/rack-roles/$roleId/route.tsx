import type { DcimRackRole } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { RACK_ROLE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { useIsInstanceOperator } from '~/hooks/use-is-instance-operator';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/rack-roles/$roleId')({
  staticData: { breadcrumb: (data) => (data as DcimRackRole)?.name ?? 'Rack Role' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['dcim-rack-role', params.roleId],
      queryFn: () => tsr.getDcimRackRole.query({ params: { id: params.roleId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load rack role');
    return response.body;
  },
  component: RackRoleLayout,
});

function RackRoleLayout() {
  const { roleId } = Route.useParams();
  const { isInstanceOperator } = useIsInstanceOperator();
  const basePath = `/dcim/rack-roles/${roleId}`;

  const { data, isPending } = tsr.getDcimRackRole.useQuery({
    queryKey: ['dcim-rack-role', roleId],
    queryData: { params: { id: roleId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Rack Role Detail');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">Rack role not found.</p>;
  }

  const role = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {role.color && <ColorSwatch color={role.color} compact />}
            <TypewriterText text={role.name} />
          </span>
        }
        description={role.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={role.id} />
            <span>Slug: {role.slug}</span>
          </>
        }
        actions={
          isInstanceOperator && (
            <>
              <ButtonLink variant="outline" size="sm" to="/dcim/rack-roles/$roleId/edit" params={{ roleId }}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
              <ButtonLink variant="destructive" size="sm" to="/dcim/rack-roles/$roleId/delete" params={{ roleId }}>
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            </>
          )
        }
      >
        <DetailTabs basePath={basePath} tabs={RACK_ROLE_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
