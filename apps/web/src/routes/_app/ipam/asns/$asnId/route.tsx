import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { ASN_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFactCopy, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { asnLabel, isRecord } from '@repo/utils';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { ArrowLeftRight, Hash, Pencil, Trash2 } from 'lucide-react';
import { EntityFact } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { tsr } from '~/lib/api';
import { IpamDetailLayoutSkeleton } from '../../-detail-layout-skeleton';

export const Route = createFileRoute('/_app/ipam/asns/$asnId')({
  staticData: {
    breadcrumb: (data) => (isRecord(data) && typeof data.asn === 'number' ? asnLabel(data.asn) : 'ASN'),
  },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['asn', params.asnId],
      queryFn: () => tsr.getAsn.query({ params: { id: params.asnId } }),
    });
    return response.status === 200 ? response.body : null;
  },
  component: AsnLayout,
  pendingComponent: IpamDetailLayoutSkeleton,
});

function AsnLayout() {
  const { asnId } = Route.useParams();
  const { data, isPending } = tsr.getAsn.useQuery({
    queryKey: ['asn', asnId],
    queryData: { params: { id: asnId } },
  });

  useDocumentTitle(data?.status === 200 ? asnLabel(data.body.asn) : 'ASN Detail');

  if (isPending) return <IpamDetailLayoutSkeleton />;

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">ASN not found.</p>;
  }

  const asn = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={asnLabel(asn.asn)} />}
        description={asn.description}
        facts={
          <>
            <HeaderFactCopy label="asdot" icon={Hash} value={asn.asdot} />
            <HeaderFactLink to="/ipam/asns/$asnId/sessions" params={{ asnId }} label="Sessions" icon={ArrowLeftRight}>
              {asn.sessionCount}
            </HeaderFactLink>
            <EntityFact label="Organization" kind="organization" target={asn.organization} />
          </>
        }
        actions={
          <>
            <PermittedAction resource="network" action="update">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="outline"
                  size="sm"
                  to="/ipam/asns/$asnId/edit"
                  params={{ asnId }}
                >
                  <Pencil className="mr-2 h-4 w-4" />
                  Edit
                </ButtonLink>
              )}
            </PermittedAction>
            <PermittedAction resource="network" action="delete">
              {(pending) => (
                <ButtonLink
                  disabled={pending}
                  variant="destructive"
                  size="sm"
                  to="/ipam/asns/$asnId/delete"
                  params={{ asnId }}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete
                </ButtonLink>
              )}
            </PermittedAction>
          </>
        }
      >
        <DetailTabs basePath={`/ipam/asns/${asnId}`} tabs={ASN_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
