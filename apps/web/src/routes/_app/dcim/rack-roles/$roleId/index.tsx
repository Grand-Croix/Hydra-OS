import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';

const parentRoute = getRouteApi('/_app/dcim/rack-roles/$roleId');

const RackRoleIcon = entityIcon('rackRole');

export const Route = createFileRoute('/_app/dcim/rack-roles/$roleId/')({
  component: RackRoleOverview,
});

function RackRoleOverview() {
  const role = parentRoute.useLoaderData();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <RackRoleIcon className="h-5 w-5" />
          Rack role
        </CardTitle>
        <CardDescription>Functional role racks in this zone can be assigned.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{role.name}</SummaryRow>
        <SummaryRow label="Slug">{role.slug}</SummaryRow>
        <SummaryRow label="Color">{role.color ? <ColorSwatch color={role.color} /> : null}</SummaryRow>
        <SummaryRow label="Description">{role.description}</SummaryRow>
      </CardContent>
    </Card>
  );
}
