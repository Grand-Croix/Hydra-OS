import {
  DEVICE_TEST_TYPE_LABELS,
  DeviceTestStatusValues,
  DeviceTestTypeValues,
  type DeviceTestStatusEnum,
  type DeviceTestTypeEnum,
} from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { EntityPanelHeader, EntityPanelSheet } from '@repo/ui/components/entity-panel';
import { formatDuration, formatShortDateTime } from '@repo/utils';
import { Clock, FlaskConical, ListChecks } from 'lucide-react';
import type { ReactNode } from 'react';
import { dateFilter, enumFilter, yesNoFilter } from '../filter-fields';
import type { ServerColumnDef } from '../hooks/use-server-table';
import { DiagnosticDataView } from './diagnostic-data-view';

interface DeviceTestRunSummary {
  type: DeviceTestTypeEnum;
  status: DeviceTestStatusEnum;
  testPassed: boolean | null;
  startTime: string;
  endTime: string | null;
  durationSeconds: number | null;
  data?: unknown;
}

function TestStatusBadge({ status }: { status: DeviceTestStatusEnum }) {
  return <Badge variant={status === 'Running' ? 'info' : 'success'}>{status}</Badge>;
}

function TestResultBadge({ testPassed }: { testPassed: boolean | null }) {
  if (testPassed === null) return <Badge variant="warning">Pending result</Badge>;
  return <Badge variant={testPassed ? 'success' : 'destructive'}>{testPassed ? 'Passed' : 'Failed'}</Badge>;
}

export const DEVICE_TEST_RUN_FILTER_FIELDS = [
  enumFilter('type', 'Test', DeviceTestTypeValues),
  enumFilter('status', 'Status', DeviceTestStatusValues),
  yesNoFilter('testPassed', 'Passed'),
  dateFilter('startTime', 'Started'),
];

/** `renderDevice` adds a leading Device column; each app links it through its own entity chip. */
export function deviceTestRunColumns<T extends DeviceTestRunSummary>(
  renderDevice?: (run: T) => ReactNode,
): ServerColumnDef<T>[] {
  const deviceColumn: ServerColumnDef<T>[] = renderDevice
    ? [
        {
          id: 'deviceId',
          header: 'Device',
          sortField: 'deviceId',
          size: 220,
          cell: ({ row }) => renderDevice(row.original),
        },
      ]
    : [];
  return [
    ...deviceColumn,
    {
      id: 'type',
      header: 'Test',
      sortField: 'type',
      size: 180,
      cell: ({ row }) => DEVICE_TEST_TYPE_LABELS[row.original.type],
    },
    {
      id: 'status',
      header: 'Status',
      sortField: 'status',
      size: 120,
      cell: ({ row }) => <TestStatusBadge status={row.original.status} />,
    },
    {
      id: 'testPassed',
      header: 'Result',
      sortField: 'testPassed',
      size: 150,
      cell: ({ row }) => <TestResultBadge testPassed={row.original.testPassed} />,
    },
    {
      id: 'startTime',
      header: 'Started',
      sortField: 'startTime',
      size: 170,
      breakpoint: 'tablet',
      cell: ({ row }) => formatShortDateTime(row.original.startTime),
    },
    {
      id: 'durationSeconds',
      header: 'Duration',
      sortField: 'durationSeconds',
      size: 110,
      breakpoint: 'desktop',
      cell: ({ row }) => formatDuration(row.original.durationSeconds),
    },
  ];
}

interface DeviceTestRunPanelProps {
  run: DeviceTestRunSummary | undefined;
  onClose: () => void;
  onStep?: (delta: 1 | -1) => void;
  /** Link chip to the tested device; omitted on a device's own tab. */
  device?: ReactNode;
  /** Replace the default Results section, e.g. with a richer report for one test type. */
  sections?: ReactNode;
}

/** Row panel of a test runs table: what ran, when, and its recorded results. */
export function DeviceTestRunPanel({ run, onClose, onStep, device, sections }: DeviceTestRunPanelProps) {
  return (
    <EntityPanelSheet open={run !== undefined} onOpenChange={(open) => !open && onClose()} onStep={onStep}>
      {run && (
        <>
          <EntityPanelHeader
            icon={FlaskConical}
            title={DEVICE_TEST_TYPE_LABELS[run.type]}
            status={<TestStatusBadge status={run.status} />}
          />
          <div className="mt-6 space-y-5">
            <DetailSection icon={Clock} title="Run">
              {device && <SummaryRow label="Device">{device}</SummaryRow>}
              <SummaryRow label="Result">
                <TestResultBadge testPassed={run.testPassed} />
              </SummaryRow>
              <SummaryRow label="Started">{formatShortDateTime(run.startTime)}</SummaryRow>
              <SummaryRow label="Ended">{formatShortDateTime(run.endTime)}</SummaryRow>
              <SummaryRow label="Duration">{formatDuration(run.durationSeconds)}</SummaryRow>
            </DetailSection>
            {sections ?? (
              <DetailSection icon={ListChecks} title="Results">
                {run.data ? (
                  <DiagnosticDataView data={run.data} />
                ) : (
                  <p className="text-text-muted text-sm">No results were recorded.</p>
                )}
              </DetailSection>
            )}
          </div>
        </>
      )}
    </EntityPanelSheet>
  );
}
