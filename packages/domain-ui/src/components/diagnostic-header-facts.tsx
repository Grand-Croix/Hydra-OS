import { HeaderFactCopy, HeaderFactLink } from '@repo/ui/components/header-fact';
import { useQuery } from '@tanstack/react-query';
import { CircuitBoard, HeartPulse } from 'lucide-react';
import { healthSummaryLine } from '../hooks/health-copy';
import { HEALTH_SUMMARY_POLL_MS } from '../hooks/poll-intervals';
import { diagnosticsKeys, useDiagnosticsApi } from '../hooks/use-diagnostics-api';

export interface DiagnosticDevice {
  id: string;
  displayName: string;
  zoneId: string | null;
  zoneName: string | null;
  bmcIp: string | null;
  deployedOs: boolean;
  status: string | null;
}

export function BmcHeaderFact({ device }: { device: DiagnosticDevice }) {
  return <HeaderFactCopy label="BMC" icon={CircuitBoard} value={device.bmcIp} />;
}

export function HealthHeaderFact({ device }: { device: DiagnosticDevice }) {
  const api = useDiagnosticsApi();
  const query = useQuery({
    queryKey: diagnosticsKeys.health(device.id),
    queryFn: () => api.healthSummary(device.id),
    refetchInterval: HEALTH_SUMMARY_POLL_MS,
  });
  if (query.data === undefined) return null;
  const known = query.data.source !== 'none' && query.data.checkedAt !== null;
  const reachability = query.data.checks?.reachability;
  return (
    <HeaderFactLink to={api.hrefs.health(device.id)} label="Health" icon={HeartPulse}>
      {known && `${healthSummaryLine(query.data, Date.now())}${reachability ? ` BMC ${reachability}.` : ''}`}
    </HeaderFactLink>
  );
}
