import type { Circuit, CircuitTermination, CircuitTerminationSide } from '@repo/api-client';
import { circuitRateLabel, CircuitStatusBadge } from '@repo/domain-ui/components/circuit-badges';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid, FactStack } from '@repo/ui/components/fact-grid';
import { formatShortDate } from '@repo/utils';
import { getRouteApi } from '@tanstack/react-router';
import { ArrowLeftToLine, ArrowRightToLine, Info, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConnectionActions, ConnectionCell } from '~/components/connection-card';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { SummaryChip } from '~/components/summary-chips';
import { usePermissions } from '~/hooks/use-permissions';
import { useCircuit, useRefreshCircuits } from '../-use-circuit';
import { TerminationEndpoint, terminationOn } from '../../-circuit-cells';
import { SessionsTable } from '../../../bgp/-sessions-table';

const circuitRoute = getRouteApi('/_app/circuits/circuits/$circuitId');
const SessionIcon = entityIcon('bgpSession');

function TerminationActions({ circuit, side }: { circuit: Circuit; side: CircuitTerminationSide }) {
  const { can } = usePermissions();
  const params = { circuitId: circuit.id, side };

  if (!terminationOn(circuit, side)) {
    return can('network', 'create') ? (
      <ButtonLink
        variant="ghost"
        size="sm"
        className="h-7 px-2"
        to="/circuits/circuits/$circuitId/terminations/$side/create"
        params={params}
        aria-label={`Add termination ${side}`}
      >
        <Plus className="mr-1 h-3 w-3" />
        Add
      </ButtonLink>
    ) : null;
  }

  return can('network', 'update') ? (
    <div className="flex gap-1">
      <ButtonLink
        variant="ghost"
        size="sm"
        className="h-7 px-2"
        to="/circuits/circuits/$circuitId/terminations/$side/edit"
        params={params}
        aria-label={`Edit termination ${side}`}
      >
        <Pencil className="mr-1 h-3 w-3" />
        Edit
      </ButtonLink>
      <ButtonLink
        variant="ghost"
        size="sm"
        className="h-7 px-2"
        to="/circuits/circuits/$circuitId/terminations/$side/delete"
        params={params}
        aria-label={`Delete termination ${side}`}
      >
        <Trash2 className="h-3 w-3" />
      </ButtonLink>
    </div>
  ) : null;
}

/** Its cable and far end; a side on a provider network cannot be cabled (NetBox `CableTermination.clean`). */
function TerminationConnection({ circuit, termination }: { circuit: Circuit; termination: CircuitTermination }) {
  const refresh = useRefreshCircuits();
  if (termination.providerNetwork) return <span className="text-text-muted">Not cabled (provider network)</span>;
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2">
      <ConnectionCell connection={termination} />
      <ConnectionActions
        port={{ type: 'CIRCUIT_TERMINATION', id: termination.id, circuitId: circuit.id }}
        connection={termination}
        onChanged={() => void refresh()}
        withTrace
      />
    </span>
  );
}

function TerminationCard({ circuit, side }: { circuit: Circuit; side: CircuitTerminationSide }) {
  const termination = terminationOn(circuit, side);
  const Icon = side === 'A' ? ArrowLeftToLine : ArrowRightToLine;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-5 w-5" />
          Termination {side}
        </CardTitle>
        <CardAction>
          <TerminationActions circuit={circuit} side={side} />
        </CardAction>
      </CardHeader>
      <CardContent>
        {termination ? (
          <>
            {termination.zone ? (
              <>
                <SummaryRow label="Zone">
                  <SummaryChip kind="zone" summary={termination.zone} />
                </SummaryRow>
                <SummaryRow label="Region">
                  <SummaryChip kind="region" summary={termination.zone.region} />
                </SummaryRow>
              </>
            ) : (
              <SummaryRow label="Provider network">
                <TerminationEndpoint termination={termination} />
              </SummaryRow>
            )}
            <SummaryRow label="Connection">
              <TerminationConnection circuit={circuit} termination={termination} />
            </SummaryRow>
            <SummaryRow label="Port speed">{circuitRateLabel(termination.portSpeed)}</SummaryRow>
            <SummaryRow label="Upstream speed">{circuitRateLabel(termination.upstreamSpeed)}</SummaryRow>
            <SummaryRow label="Cross-connect">{termination.xconnectId}</SummaryRow>
            <SummaryRow label="Description">{termination.description}</SummaryRow>
          </>
        ) : (
          <p className="text-text-muted text-sm">No termination on this side.</p>
        )}
      </CardContent>
    </Card>
  );
}

/** Overview body; the termination dialog routes render it behind their dialog so the page stays in place. */
export function CircuitOverview() {
  const { circuitId } = circuitRoute.useParams();
  const { item: circuit } = useCircuit(circuitId);
  if (!circuit) return null;

  return (
    <div className="space-y-4">
      <FactGrid className="items-start">
        <FactCard icon={Info} title="Circuit">
          <SummaryRow label="Provider">
            <EntityChip kind="provider" id={circuit.provider.id} label={circuit.provider.name} />
          </SummaryRow>
          <SummaryRow label="Type">
            <EntityChip kind="circuitType" id={circuit.circuitType.id} label={circuit.circuitType.name} />
          </SummaryRow>
          <SummaryRow label="Status">
            <CircuitStatusBadge status={circuit.status} />
          </SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={circuit.organization} />
          </SummaryRow>
          <SummaryRow label="Install date">
            {circuit.installDate ? formatShortDate(circuit.installDate) : null}
          </SummaryRow>
          <SummaryRow label="Termination date">
            {circuit.terminationDate ? formatShortDate(circuit.terminationDate) : null}
          </SummaryRow>
          <SummaryRow label="Commit rate">{circuitRateLabel(circuit.commitRate)}</SummaryRow>
          <SummaryRow label="Description">{circuit.description}</SummaryRow>
          <SummaryRow label="Comments">{circuit.comments}</SummaryRow>
        </FactCard>
        <FactStack>
          <TerminationCard circuit={circuit} side="A" />
          <TerminationCard circuit={circuit} side="Z" />
        </FactStack>
      </FactGrid>
      <SessionsTable
        name="circuit-bgp-sessions"
        filter={{ circuitId: circuit.id }}
        hide="circuit"
        emptyMessage="No BGP sessions on this circuit"
        header={
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <SessionIcon className="h-5 w-5" />
              BGP sessions
            </CardTitle>
            <CardDescription>Sessions carried by this circuit.</CardDescription>
          </CardHeader>
        }
      />
    </div>
  );
}
