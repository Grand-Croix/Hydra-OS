import { Badge } from '@repo/ui/components/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/stacks/$stackId/')({
  component: StackOverview,
});

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium break-all">{value}</span>
    </div>
  );
}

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
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Identity</CardTitle>
        </CardHeader>
        <CardContent>
          <InfoRow label="UID" value={<code className="text-xs">{graph?.id ?? stackId}</code>} />
          <InfoRow label="Phase" value={graph?.phase ?? '—'} />
          <InfoRow label="Converged" value={graph?.converged ? 'yes' : 'no'} />
          <InfoRow label="Image" value={graph?.image ?? '—'} />
          <InfoRow label="Roles" value={graph?.roleOrder?.length ?? 0} />
          <InfoRow label="Hosts" value={graph?.hosts?.length ?? 0} />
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
    </div>
  );
}
