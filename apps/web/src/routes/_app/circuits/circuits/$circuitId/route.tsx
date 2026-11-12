import type { Circuit } from '@repo/api-client';
import { CircuitStatusBadge, CircuitTypeBadge } from '@repo/domain-ui/components/circuit-badges';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { CIRCUIT_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Button } from '@repo/ui/components/button';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { ArrowDownUp, Pencil, Trash2 } from 'lucide-react';
import { EntityChip } from '~/components/entity-chip';
import { TagsEditor } from '~/components/tags-editor';
import { usePermissions } from '~/hooks/use-permissions';
import { tsr } from '~/lib/api';
import { useCircuit, useRefreshCircuits } from '../-use-circuit';
import { terminationOn } from '../../-circuit-cells';

export const Route = createFileRoute('/_app/circuits/circuits/$circuitId')({
  staticData: { breadcrumb: (data) => (data as Circuit)?.cid ?? 'Circuit' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['circuit', params.circuitId],
      queryFn: () => tsr.getCircuit.query({ params: { id: params.circuitId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load circuit');
    return response.body;
  },
  component: CircuitLayout,
});

function SwapButton({ circuit }: { circuit: Circuit }) {
  const refresh = useRefreshCircuits();
  const swap = tsr.swapCircuitTerminations.useMutation({
    meta: { successMessage: 'Terminations swapped' },
    onSuccess: refresh,
  });
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={!terminationOn(circuit, 'A') || !terminationOn(circuit, 'Z') || swap.isPending}
      onClick={() => swap.mutate({ params: { circuitId: circuit.id }, body: {} })}
    >
      <ArrowDownUp className="mr-2 h-4 w-4" />
      Swap A/Z
    </Button>
  );
}

function CircuitLayout() {
  const { circuitId } = Route.useParams();
  const { item: circuit, isPending } = useCircuit(circuitId);
  const { can } = usePermissions();
  useDocumentTitle(circuit?.cid ?? 'Circuit');

  if (isPending) {
    return (
      <div className="space-y-6">
        <div className="space-y-3">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-96" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!circuit) {
    return (
      <Card>
        <CardContent className="py-8 text-center">
          <p className="text-text-muted">Circuit not found.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={circuit.cid} />}
        meta={
          <>
            <CircuitStatusBadge status={circuit.status} />
            <CircuitTypeBadge name={circuit.circuitType.name} color={circuit.circuitType.color} />
            <EntityChip kind="provider" id={circuit.provider.id} label={circuit.provider.name} />
          </>
        }
        tags={<TagsEditor key={circuit.id} objectType="CIRCUIT" objectId={circuit.id} />}
        actions={
          <>
            {can('network', 'update') ? <SwapButton circuit={circuit} /> : null}
            {can('network', 'update') ? (
              <ButtonLink variant="outline" size="sm" to="/circuits/circuits/$circuitId/edit" params={{ circuitId }}>
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
            ) : null}
            {can('network', 'delete') ? (
              <ButtonLink
                variant="destructive"
                size="sm"
                to="/circuits/circuits/$circuitId/delete"
                params={{ circuitId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            ) : null}
          </>
        }
      >
        <DetailTabs basePath={`/circuits/circuits/${circuitId}`} tabs={CIRCUIT_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
