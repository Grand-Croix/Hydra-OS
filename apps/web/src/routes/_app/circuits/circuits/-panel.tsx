import type { Circuit } from '@repo/api-client';
import { circuitRateLabel, CircuitStatusBadge } from '@repo/domain-ui/components/circuit-badges';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { linkOptions } from '@tanstack/react-router';
import { ArrowLeftToLine, ArrowRightToLine, Info } from 'lucide-react';
import { ConnectionCell } from '~/components/connection-card';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { usePermissions } from '~/hooks/use-permissions';
import { TerminationEndpoint, terminationOn } from '../-circuit-cells';
import { useCircuit } from './-use-circuit';

function SideSection({ circuit, side }: { circuit: Circuit; side: 'A' | 'Z' }) {
  const termination = terminationOn(circuit, side);
  return (
    <DetailSection icon={side === 'A' ? ArrowLeftToLine : ArrowRightToLine} title={`Termination ${side}`}>
      {termination ? (
        <>
          <SummaryRow label="Ends at">
            <TerminationEndpoint termination={termination} />
          </SummaryRow>
          <SummaryRow label="Connection">
            <ConnectionCell connection={termination} />
          </SummaryRow>
        </>
      ) : (
        <p className="text-text-muted text-sm">No termination</p>
      )}
    </DetailSection>
  );
}

function EditAction({ circuit }: { circuit: Circuit }) {
  const { can } = usePermissions();
  if (!can('network', 'update')) return null;
  return (
    <ButtonLink variant="outline" to="/circuits/circuits/$circuitId/edit" params={{ circuitId: circuit.id }}>
      Edit
    </ButtonLink>
  );
}

export const circuitPanel = definePanel<Circuit>(entityIcon('circuit'), {
  useItem: useCircuit,
  title: (circuit) => circuit.cid,
  status: (circuit) => <CircuitStatusBadge status={circuit.status} />,
  counts: (circuit) => [
    { label: 'Terminations', value: circuit.terminations.length },
    { label: 'BGP sessions', value: circuit.bgpSessionCount },
  ],
  sections: (circuit) => (
    <>
      <DetailSection icon={Info} title="Circuit">
        <SummaryRow label="Provider">
          <EntityChip kind="provider" id={circuit.provider.id} label={circuit.provider.name} />
        </SummaryRow>
        <SummaryRow label="Type">
          <EntityChip kind="circuitType" id={circuit.circuitType.id} label={circuit.circuitType.name} />
        </SummaryRow>
        <SummaryRow label="Commit rate">{circuitRateLabel(circuit.commitRate)}</SummaryRow>
        <SummaryRow label="Description">{circuit.description}</SummaryRow>
        <SummaryRow label="Tags">
          <TagChips tags={circuit.tags} />
        </SummaryRow>
      </DetailSection>
      <SideSection circuit={circuit} side="A" />
      <SideSection circuit={circuit} side="Z" />
    </>
  ),
  actions: (circuit) => <EditAction circuit={circuit} />,
  fullPage: (circuit) => linkOptions({ to: '/circuits/circuits/$circuitId', params: { circuitId: circuit.id } }),
});
