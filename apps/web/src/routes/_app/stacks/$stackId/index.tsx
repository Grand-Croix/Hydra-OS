import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/stacks/$stackId/')({
  component: StackOverview,
});

function StackOverview() {
  const { stackId } = Route.useParams();

  const graphQ = tsr.getStackById.useQuery({ queryKey: ['stack', stackId], queryData: { params: { id: stackId } } });
  const provQ = tsr.getStackProvisioning.useQuery({
    queryKey: ['stack', stackId, 'provisioning'],
    queryData: { params: { id: stackId } },
  });

  const graph = graphQ.data?.status === 200 ? graphQ.data.body : undefined;
  const provisioning = provQ.data?.status === 200 ? provQ.data.body.entries : [];

  return (
    <FactGrid>
      <Card>
        <CardHeader>
          <CardTitle>Identity</CardTitle>
        </CardHeader>
        <CardContent>
          <SummaryRow label="UID">
            <code className="text-xs">{graph?.id ?? stackId}</code>
          </SummaryRow>
          <SummaryRow label="Phase">{graph?.phase}</SummaryRow>
          <SummaryRow label="Converged">{graph?.converged ? 'yes' : 'no'}</SummaryRow>
          <SummaryRow label="Image">{graph?.image && <span className="break-all">{graph.image}</span>}</SummaryRow>
          <SummaryRow label="Roles">{graph?.roleOrder?.length ?? 0}</SummaryRow>
          <SummaryRow label="Hosts">{graph?.hosts?.length ?? 0}</SummaryRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Provisioning</CardTitle>
        </CardHeader>
        <CardContent>
          {provisioning.length ? (
            provisioning.map((p, i) => (
              <div key={`${p.hostId}-${i}`} className="flex items-center justify-between gap-2 py-1 text-sm">
                <span className="min-w-0 flex-1 truncate" title={p.hostId}>
                  {p.hostId}
                </span>
                <Badge variant={p.status === 'failed' ? 'destructive' : p.status === 'ok' ? 'default' : 'outline'}>
                  {p.status}
                </Badge>
              </div>
            ))
          ) : (
            <p className="text-muted-foreground text-sm">No provisioning requests.</p>
          )}
        </CardContent>
      </Card>
    </FactGrid>
  );
}
