import type { DcimCable, DcimCableEnd } from '@repo/api-client';
import { CableStatusBadge, cableFlags } from '@repo/domain-ui/components/cable-badges';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { cableLabel, cableLengthLabel, cableTypeLabel } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { ArrowLeftToLine, ArrowRightToLine, Info, Tag, type LucideIcon } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';
import { cableEndChips } from './cable-cells';
import { useCable } from './use-cable';

function EndSection({ icon, title, end }: { icon: LucideIcon; title: string; end: DcimCableEnd | null }) {
  return (
    <DetailSection icon={icon} title={title}>
      <SummaryRow label="Port" nullFallback="No termination">
        {cableEndChips(end)}
      </SummaryRow>
      <SummaryRow label="Rack">{end?.rack ? <SummaryChip kind="rack" summary={end.rack} /> : null}</SummaryRow>
      <SummaryRow label="Zone">{end?.zone ? <SummaryChip kind="zone" summary={end.zone} /> : null}</SummaryRow>
    </DetailSection>
  );
}

export const cablePanel = definePanel<DcimCable>(entityIcon('cable'), {
  useItem: useCable,
  title: cableLabel,
  status: (cable) => <CableStatusBadge status={cable.status} />,
  counts: (cable) => [{ label: 'Terminations', value: cable.terminationCount }],
  sections: (cable) => (
    <>
      <DetailSection icon={Info} title="Cable">
        <SummaryRow label="Type">{cableTypeLabel(cable.type)}</SummaryRow>
        <SummaryRow label="Length">{cableLengthLabel(cable)}</SummaryRow>
        <SummaryRow label="Flags">{cableFlags(cable)}</SummaryRow>
      </DetailSection>
      <EndSection icon={ArrowLeftToLine} title="A side" end={cable.aTermination} />
      <EndSection icon={ArrowRightToLine} title="B side" end={cable.bTermination} />
      <DetailSection icon={Tag} title="Tags">
        <TagChips tags={cable.tags} />
      </DetailSection>
    </>
  ),
  actions: (cable) => (
    <ButtonLink variant="outline" to="/dcim/cables/$cableId/edit" params={{ cableId: cable.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (cable) => linkOptions({ to: '/dcim/cables/$cableId', params: { cableId: cable.id } }),
});
