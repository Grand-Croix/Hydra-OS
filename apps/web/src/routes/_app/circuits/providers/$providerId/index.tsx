import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { useProvider } from '../-panel';

const parentRoute = getRouteApi('/_app/circuits/providers/$providerId');

const ProviderIcon = entityIcon('provider');

export const Route = createFileRoute('/_app/circuits/providers/$providerId/')({
  component: ProviderOverview,
});

function ProviderOverview() {
  const { providerId } = parentRoute.useParams();
  const { item: provider } = useProvider(providerId);
  if (!provider) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ProviderIcon className="h-5 w-5" />
          Provider
        </CardTitle>
        <CardDescription>Carrier or vendor delivering circuits and networks.</CardDescription>
      </CardHeader>
      <CardContent>
        <SummaryRow label="Name">{provider.name}</SummaryRow>
        <SummaryRow label="Slug">{provider.slug}</SummaryRow>
        <SummaryRow label="Description">{provider.description}</SummaryRow>
        <SummaryRow label="Comments">{provider.comments}</SummaryRow>
      </CardContent>
    </Card>
  );
}
