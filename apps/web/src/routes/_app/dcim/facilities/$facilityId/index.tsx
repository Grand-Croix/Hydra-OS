import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { ExternalLink } from '../-external-link';

const parentRoute = getRouteApi('/_app/dcim/facilities/$facilityId');

const FacilityIcon = entityIcon('facility');

export const Route = createFileRoute('/_app/dcim/facilities/$facilityId/')({
  component: FacilityOverview,
});

function FacilityOverview() {
  const facility = parentRoute.useLoaderData();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FacilityIcon className="h-5 w-5" />
          Facility
        </CardTitle>
        <CardDescription>Site operator that owns colocations and their zones.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{facility.name}</SummaryRow>
        <SummaryRow label="Operator">{facility.operator}</SummaryRow>
        <SummaryRow label="Website">{facility.website ? <ExternalLink href={facility.website} /> : null}</SummaryRow>
        <SummaryRow label="Notes">{facility.notes}</SummaryRow>
      </CardContent>
    </Card>
  );
}
