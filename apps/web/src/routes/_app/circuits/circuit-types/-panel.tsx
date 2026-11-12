import type { CircuitType } from '@repo/api-client';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { definePanel } from '@repo/ui/components/entity-panel';
import { entityIcon } from '~/components/entity-chip';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

export function useCircuitType(id: string) {
  const { data, isPending } = tsr.getCircuitType.useQuery({
    queryKey: ['circuit-type', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const circuitTypePanel = definePanel<CircuitType>(entityIcon('circuitType'), {
  useItem: useCircuitType,
  title: (type) => type.name,
  status: (type) => (type.color ? <ColorSwatch color={type.color} compact /> : null),
  counts: (type) => [{ label: 'Circuits', value: type.circuitCount }],
  sections: (type) => (
    <>
      <DetailSection icon={Info} title="Circuit type">
        <SummaryRow label="Slug">{type.slug}</SummaryRow>
        <SummaryRow label="Color">{type.color ? <ColorSwatch color={type.color} /> : null}</SummaryRow>
        <SummaryRow label="Description">{type.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(type.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(type.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (type) => (
    <OperatorOnly>
      <ButtonLink variant="outline" to="/circuits/circuit-types/$typeId/edit" params={{ typeId: type.id }}>
        Edit
      </ButtonLink>
    </OperatorOnly>
  ),
  fullPage: (type) => linkOptions({ to: '/circuits/circuit-types/$typeId', params: { typeId: type.id } }),
});
