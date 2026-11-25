import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { MapPin } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { countVertices, formatCentroid } from '../-region-geography';

const parentRoute = getRouteApi('/_app/dcim/regions/$regionId');

const RegionIcon = entityIcon('region');

export const Route = createFileRoute('/_app/dcim/regions/$regionId/')({
  component: RegionOverview,
});

function RegionOverview() {
  const region = parentRoute.useLoaderData();

  return (
    <FactGrid>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <RegionIcon className="h-5 w-5" />
            Region
          </CardTitle>
          <CardDescription>Geographic grouping zones are assigned to by their coordinates.</CardDescription>
        </CardHeader>
        <CardContent>
          <SummaryRow label="Name">{region.name}</SummaryRow>
          <SummaryRow label="Slug">{region.slug}</SummaryRow>
          <SummaryRow label="Description">{region.description}</SummaryRow>
          <SummaryRow label="Color">{region.color ? <ColorSwatch color={region.color} /> : null}</SummaryRow>
          <SummaryRow label="Priority">{region.priority}</SummaryRow>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5" />
            Geography
          </CardTitle>
          <CardDescription>Anchor point and boundary used for point-in-polygon assignment.</CardDescription>
        </CardHeader>
        <CardContent>
          <SummaryRow label="Centroid">{formatCentroid(region)}</SummaryRow>
          <SummaryRow label="Polygons">{region.boundary.coordinates.length}</SummaryRow>
          <SummaryRow label="Vertices">{countVertices(region.boundary)}</SummaryRow>
        </CardContent>
      </Card>
    </FactGrid>
  );
}
