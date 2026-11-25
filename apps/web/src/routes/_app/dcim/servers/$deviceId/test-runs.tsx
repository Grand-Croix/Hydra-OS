import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute, getRouteApi } from '@tanstack/react-router';
import { FlaskConical } from 'lucide-react';
import { DeviceTestRunsTable } from '../../-components/device-test-runs-table';

const parentRoute = getRouteApi('/_app/dcim/servers/$deviceId');

export const Route = createFileRoute('/_app/dcim/servers/$deviceId/test-runs')({
  staticData: { breadcrumb: 'Test Runs' },
  component: ServerTestRuns,
});

function ServerTestRuns() {
  const device = parentRoute.useLoaderData();
  const displayName = device.dcim?.nickname || device.name;
  useDocumentTitle(`${displayName} - Test Runs`);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5" />
          Test Runs
        </CardTitle>
        <CardDescription>Hardware test results for {displayName}.</CardDescription>
      </CardHeader>
      <CardContent>
        <DeviceTestRunsTable deviceId={device.id} tableName={`dcim-device-test-runs-${device.id}`} />
      </CardContent>
    </Card>
  );
}
