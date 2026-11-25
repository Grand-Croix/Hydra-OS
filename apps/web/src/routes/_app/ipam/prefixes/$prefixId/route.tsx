import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { PREFIX_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { withTabCounts } from '@repo/domain-ui/hooks/server-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { prefixBreadcrumb } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { MapPin, Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { AllocatePrefixDialog } from '~/components/prefixes/allocate-prefix-dialog';
import { usePrefix } from '~/components/prefixes/use-prefix';
import { TagsEditor } from '~/components/tags-editor';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId')({
  staticData: {
    breadcrumb: prefixBreadcrumb,
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['prefix', params.prefixId],
      queryFn: () => tsr.getPrefix.query({ params: { id: params.prefixId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: PrefixLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function PrefixLayout() {
  const { prefixId } = Route.useParams();

  const { item: prefix, isPending } = usePrefix(prefixId);

  useDocumentTitle(prefix?.prefix ?? 'Prefix Detail');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!prefix) {
    return <p className="text-text-muted py-8 text-center">Prefix not found.</p>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={prefix.prefix} />}
        description={prefix.description}
        meta={<IpamStatusBadge status={prefix.status} />}
        facts={
          <>
            <EntityFact label="VRF" kind="vrf" target={prefix.vrf} />
            <EntityFact label="Zone" kind="zone" target={prefix.zone} />
          </>
        }
        tags={<TagsEditor key={prefixId} objectType="PREFIX" objectId={prefixId} />}
        actions={
          <>
            <AllocatePrefixDialog prefixId={prefixId} prefix={prefix.prefix} />
            <ButtonLink
              variant="outline"
              size="sm"
              to="/ipam/ip-addresses/create"
              search={{ vrfId: prefix.vrfId ?? undefined, prefixId }}
            >
              <MapPin className="mr-2 h-4 w-4" />
              Add IP
            </ButtonLink>
            <PermittedAction resource="ipam" action="update">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="outline"
                  size="sm"
                  to="/ipam/prefixes/$prefixId/edit"
                  params={{ prefixId }}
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
                  to="/ipam/prefixes/$prefixId/delete"
                  params={{ prefixId }}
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
          basePath={`/ipam/prefixes/${prefixId}`}
          tabs={withTabCounts(PREFIX_TABS, {
            'child-prefixes': prefix.childCount,
            'ip-ranges': prefix.ipRangeCount,
            'ip-addresses': prefix.utilization.used,
          })}
        />
      </PageHeader>
      <Outlet />
    </div>
  );
}
