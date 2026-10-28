import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';

const parentRoute = getRouteApi('/_app/manufacturers/$manufacturerId');

const ManufacturerIcon = entityIcon('manufacturer');

export const Route = createFileRoute('/_app/manufacturers/$manufacturerId/')({
  component: ManufacturerOverview,
});

function ManufacturerOverview() {
  const manufacturer = parentRoute.useLoaderData();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ManufacturerIcon className="h-5 w-5" />
          Manufacturer
        </CardTitle>
        <CardDescription>Hardware vendor referenced by device models.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{manufacturer.name}</SummaryRow>
        <SummaryRow label="Slug">{manufacturer.slug}</SummaryRow>
        <SummaryRow label="Description">{manufacturer.description}</SummaryRow>
      </CardContent>
    </Card>
  );
}
