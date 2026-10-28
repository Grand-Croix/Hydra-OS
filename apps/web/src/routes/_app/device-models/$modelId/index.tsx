import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { MetadataCard } from '@repo/ui/components/metadata-card';
import { Skeleton } from '@repo/ui/components/skeleton';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/device-models/$modelId/')({
  component: DeviceModelOverview,
});

function DeviceModelOverview() {
  const { modelId } = Route.useParams();

  const { data, isPending } = tsr.getDeviceModel.useQuery({
    queryKey: ['device-model', modelId],
    queryData: { params: { id: modelId } },
  });

  if (isPending) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        {[1, 2].map((i) => (
          <Card key={i}>
            <CardContent className="space-y-3 pt-6">
              {[1, 2, 3].map((j) => (
                <Skeleton key={j} className="h-4 w-full" />
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (!data || data.status !== 200) return null;

  const dm = data.body;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent>
            <SummaryRow label="Manufacturer">{dm.manufacturer}</SummaryRow>
            <SummaryRow label="Model">{dm.model}</SummaryRow>
            <SummaryRow label="Form Factor">{dm.formFactor}</SummaryRow>
            <SummaryRow label="Description">{dm.description}</SummaryRow>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Specifications</CardTitle>
          </CardHeader>
          <CardContent>
            <SummaryRow label="Full Depth">
              <Badge variant="outline">{dm.isFullDepth ? 'Yes' : 'No'}</Badge>
            </SummaryRow>
            <SummaryRow label="Height">{dm.heightU != null ? `${dm.heightU}U` : null}</SummaryRow>
            <SummaryRow label="Max Power">{dm.maxPowerW != null ? `${dm.maxPowerW}W` : null}</SummaryRow>
          </CardContent>
        </Card>
      </div>
      <MetadataCard id={dm.id} createdAt={dm.createdAt} updatedAt={dm.updatedAt} />
    </div>
  );
}
