import type { DcimCableTrace } from '@repo/api-client';
import { CableTraceSkeleton, CableTraceView, cableTraceCrumbs } from '@repo/domain-ui/components/cable-trace-view';
import { isCablePortSlug } from '@repo/utils';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { z } from 'zod';
import { PortChip } from '~/components/cables/cable-cells';
import { portEntityKind } from '~/components/connection-card';
import { EntityChip, EntityFact } from '~/components/entity-chip';
import { EntityPanel } from '~/components/entity-panel';
import { DeviceFact, EndOwnerChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/dcim/connections_/trace/$portType/$portId')({
  params: {
    parse: ({ portType, ...rest }) => {
      if (!isCablePortSlug(portType)) throw notFound();
      return { ...rest, portType };
    },
    stringify: (params) => params,
  },
  validateSearch: z.object({ panel: z.string().optional() }),
  staticData: { breadcrumb: (data) => cableTraceCrumbs(data as DcimCableTrace | undefined, '/dcim/connections') },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['dcim-cable-trace', params.portType, params.portId],
      queryFn: () => tsr.getDcimCableTrace.query({ params }),
    });
    if (response.status !== 200) throw new Error('Failed to load cable trace');
    return response.body;
  },
  component: CableTracePage,
  pendingComponent: CableTraceSkeleton,
});

function CableTracePage() {
  const { panel } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <>
      <CableTraceView
        trace={Route.useLoaderData()}
        endChips={(end) => ({ device: <EndOwnerChip end={end} />, port: <PortChip port={end.port} /> })}
        originFacts={(end) => (
          <>
            {end.circuit ? (
              <EntityFact label="Circuit" kind="circuit" target={{ id: end.circuit.id, name: end.circuit.cid }} />
            ) : (
              <DeviceFact summary={end.device} />
            )}
            <EntityFact label="Port" kind={portEntityKind[end.port.type]} target={end.port} />
          </>
        )}
        hopPortChip={(kind, port) => <EntityChip kind={kind} id={port.id} label={port.name} />}
        circuitChip={(circuit) => <EntityChip kind="circuit" id={circuit.id} label={circuit.cid} />}
        onOpenCable={(id) => navigate({ search: { panel: id } })}
      />
      <EntityPanel kind="cable" id={panel} onClose={() => navigate({ search: {} })} />
    </>
  );
}
