import type { CircuitType } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CIRCUIT_TYPE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Code, Pencil, Spline, Trash2 } from 'lucide-react';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/circuits/circuit-types/$typeId')({
  staticData: { breadcrumb: (data) => (data as CircuitType)?.name ?? 'Circuit Type' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['circuit-type', params.typeId],
      queryFn: () => tsr.getCircuitType.query({ params: { id: params.typeId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load circuit type');
    return response.body;
  },
  component: CircuitTypeLayout,
});

function CircuitTypeLayout() {
  const { typeId } = Route.useParams();
  const basePath = `/circuits/circuit-types/${typeId}`;

  const { data, isPending } = tsr.getCircuitType.useQuery({
    queryKey: ['circuit-type', typeId],
    queryData: { params: { id: typeId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Circuit Type Detail');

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
    return <p className="text-text-muted py-8 text-center">Circuit type not found.</p>;
  }

  const circuitType = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={
          <span className="flex items-center gap-3">
            {circuitType.color && <ColorSwatch color={circuitType.color} compact />}
            <TypewriterText text={circuitType.name} />
          </span>
        }
        description={circuitType.description}
        facts={
          <>
            <HeaderFactLink
              to="/circuits/circuit-types/$typeId/circuits"
              params={{ typeId }}
              label="Circuits"
              icon={Spline}
            >
              {circuitType.circuitCount}
            </HeaderFactLink>
            <HeaderFact label="Slug" icon={Code}>
              {circuitType.slug}
            </HeaderFact>
          </>
        }
        actions={
          <OperatorOnly>
            <ButtonLink variant="outline" size="sm" to="/circuits/circuit-types/$typeId/edit" params={{ typeId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink variant="destructive" size="sm" to="/circuits/circuit-types/$typeId/delete" params={{ typeId }}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </OperatorOnly>
        }
      >
        <DetailTabs basePath={basePath} tabs={CIRCUIT_TYPE_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
