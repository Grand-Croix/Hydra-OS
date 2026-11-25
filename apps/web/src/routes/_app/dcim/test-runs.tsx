import { Card, CardContent } from '@repo/ui/components/card';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceTestRunsTable } from './-components/device-test-runs-table';

export const Route = createFileRoute('/_app/dcim/test-runs')({
  staticData: { breadcrumb: 'Test Runs' },
  component: DeviceTestRunsPage,
});

function DeviceTestRunsPage() {
  useDocumentTitle('Test Runs');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Test Runs"
        description="Burn-in and diagnostic test results across the servers in your zones."
      />
      <Card>
        <CardContent>
          <DeviceTestRunsTable tableName="dcim-device-test-runs" />
        </CardContent>
      </Card>
    </div>
  );
}
