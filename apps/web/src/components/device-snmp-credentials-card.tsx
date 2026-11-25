import { SnmpCredentialsForm } from '@repo/domain-ui/components/snmp-credentials-form';
import { httpStatusOf } from '@repo/domain-ui/hooks/api-errors';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { tsr } from '~/lib/api';

const KIND_LABELS: Record<string, string> = { SNMP_V3: 'v3', SNMP_V2C: 'v2c' };

export function DeviceSnmpCredentialsCard({
  deviceId,
  description,
  emptyText,
}: {
  deviceId: string;
  description: string;
  emptyText: string;
}) {
  const [creating, setCreating] = useState(false);
  const versionsQuery = tsr.listDeviceSecretVersions.useQuery({
    queryKey: ['device', deviceId, 'secret-versions'],
    queryData: { params: { deviceId } },
  });
  const versions = (versionsQuery.data?.status === 200 ? versionsQuery.data.body : []).filter(
    (v) => v.purpose === 'SNMP',
  );
  const current = versions.find((v) => v.invalidatedAt === null) ?? null;
  const { mutateAsync: write } = tsr.writeDeviceSecret.useMutation();

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>SNMP credentials</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
        <Button size="sm" onClick={() => setCreating((c) => !c)} className="shrink-0">
          <Plus className="mr-1 h-4 w-4" />
          {current === null ? 'Add credentials' : 'Replace credentials'}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {creating && (
          <SnmpCredentialsForm
            submitLabel="Save new version"
            onCancel={() => setCreating(false)}
            onSubmit={async ({ kind, secret }) => {
              // the call can resolve with a non-2xx response or throw it; the status is read off either
              let status: number | undefined;
              try {
                status = httpStatusOf(await write({ params: { deviceId }, body: { purpose: 'SNMP', kind, secret } }));
              } catch (error) {
                status = httpStatusOf(error);
              }
              if (status === 201) {
                setCreating(false);
                await versionsQuery.refetch();
                return null;
              }
              if (status === 409) {
                return 'The device’s zone is not enrolled yet; its zone controller key is required to seal secrets.';
              }
              if (status === 400) return 'The hub rejected these credentials; check the protocols and passphrases.';
              return 'Failed to save the credentials.';
            }}
          />
        )}

        {versionsQuery.isPending ? (
          <p className="text-muted-foreground text-sm">Loading…</p>
        ) : versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">{emptyText}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>SNMP</TableHead>
                <TableHead>Written</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.version}>
                  <TableCell>{v.version}</TableCell>
                  <TableCell>{KIND_LABELS[v.kind] ?? v.kind}</TableCell>
                  <TableCell>{new Date(v.createdAt).toLocaleString()}</TableCell>
                  <TableCell>{v.createdBy}</TableCell>
                  <TableCell>
                    {v.invalidatedAt !== null ? (
                      <Badge variant="destructive">Needs re-entry</Badge>
                    ) : v.version === current?.version ? (
                      <Badge variant="success">Current</Badge>
                    ) : (
                      <Badge variant="outline">Superseded</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
