import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { useCircuitType } from '../-panel';

const parentRoute = getRouteApi('/_app/circuits/circuit-types/$typeId');

const CircuitTypeIcon = entityIcon('circuitType');

export const Route = createFileRoute('/_app/circuits/circuit-types/$typeId/')({
  component: CircuitTypeOverview,
});

function CircuitTypeOverview() {
  const { typeId } = parentRoute.useParams();
  const { item: circuitType } = useCircuitType(typeId);
  if (!circuitType) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CircuitTypeIcon className="h-5 w-5" />
          Circuit type
        </CardTitle>
        <CardDescription>Classification applied to circuits of this kind.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{circuitType.name}</SummaryRow>
        <SummaryRow label="Slug">{circuitType.slug}</SummaryRow>
        <SummaryRow label="Color">{circuitType.color ? <ColorSwatch color={circuitType.color} /> : null}</SummaryRow>
        <SummaryRow label="Description">{circuitType.description}</SummaryRow>
      </CardContent>
    </Card>
  );
}
