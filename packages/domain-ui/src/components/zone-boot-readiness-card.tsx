import type { BootReadinessFinding, ZoneBootReadiness, ZoneControllerDhcpHealth } from '@repo/api-client';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@repo/ui/components/collapsible';
import { Skeleton } from '@repo/ui/components/skeleton';
import { BOOT_CODE, bootCodeSpec, PREFIX_FINDING_CODES, type BootCode } from '@repo/utils';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Radar } from 'lucide-react';
import { isForbiddenError } from '../hooks/api-errors';
import { relativeTime } from '../hooks/health-copy';
import { BOOT_TRAIL_POLL_MS } from '../hooks/poll-intervals';
import { diagnosticsKeys, useDiagnosticsApi, type DiagnosticsApi } from '../hooks/use-diagnostics-api';
import { BootFindingList } from './boot-finding-list';

export const PREFIX_CHECKS_FORBIDDEN_MESSAGE =
  'Not permitted to evaluate the prefix. The prefix checks need ipam:read.';
export const NO_ZONE_CONTROLLER_MESSAGE =
  'No zone controller is assigned to this zone, so nothing can answer a network boot.';
/** @deprecated Use `NO_ZONE_CONTROLLER_MESSAGE`. */
export const NO_BRIDGE_MESSAGE = NO_ZONE_CONTROLLER_MESSAGE;
export const READINESS_UNAVAILABLE_MESSAGE = 'Readiness could not be evaluated.';

export type ZoneReadinessVerdict =
  | { kind: 'ready' }
  | { kind: 'blocked'; first: BootReadinessFinding }
  | { kind: 'warnings' }
  | { kind: 'unknown'; reason: string }
  | { kind: 'noZctrl' };

// a check that did not run is a reason, never an empty findings list
export function zoneReadinessVerdict(readiness: ZoneBootReadiness): ZoneReadinessVerdict {
  const first = readiness.findings.find((finding) => finding.severity === 'error');
  if (first !== undefined) return { kind: 'blocked', first };
  if (!readiness.evaluated.bridgeHealth) {
    return { kind: 'unknown', reason: 'the zone controller presence hash could not be read' };
  }
  if (readiness.bridges.length === 0) return { kind: 'noZctrl' };
  if (readiness.zoneServesDhcp === null) {
    return { kind: 'unknown', reason: 'no online zone controller has reported whether it answers DHCP' };
  }
  if (!readiness.evaluated.gateway) return { kind: 'unknown', reason: 'the prefix checks did not run' };
  if (!readiness.ready) return { kind: 'unknown', reason: 'a readiness check did not pass' };
  if (readiness.findings.length > 0) return { kind: 'warnings' };
  return { kind: 'ready' };
}

export function verdictLine(verdict: ZoneReadinessVerdict): string {
  switch (verdict.kind) {
    case 'ready':
      return 'This zone can network boot.';
    case 'blocked':
      return `This zone cannot network boot: ${verdict.first.code} ${bootCodeSpec(verdict.first.code).title}.`;
    case 'warnings':
      return 'This zone can network boot with warnings.';
    case 'unknown':
      return `Readiness is unknown: ${verdict.reason}.`;
    case 'noZctrl':
      return NO_ZONE_CONTROLLER_MESSAGE;
  }
}

export function zoneControllerChipLabel(zctrl: ZoneControllerDhcpHealth): string {
  const role = zctrl.isLeader ? 'leader' : 'standby';
  const dhcp = !zctrl.online
    ? 'offline'
    : zctrl.dhcp === null
      ? 'health unknown'
      : zctrl.dhcp.answering
        ? 'answering'
        : 'idle';
  return `${zctrl.instanceId} · ${role} · ${dhcp}`;
}

/** @deprecated Use `zoneControllerChipLabel`. */
export const bridgeChipLabel = zoneControllerChipLabel;

interface FindingLinkContext {
  finding: BootReadinessFinding;
  zoneId: string;
  api: DiagnosticsApi;
}

// pages the registry remedy names for codes the prefix DHCP settings link does not cover
export const FINDING_LINKS: Partial<
  Record<BootCode, (context: FindingLinkContext) => { href: string; label: string } | null>
> = {
  [BOOT_CODE.liveOsNoNetwork]: ({ finding, api }) => {
    if (finding.prefixId === null || !api.gates.can('prefix.open')) return null;
    const href = api.hrefs.prefix(finding.prefixId);
    return href === null ? null : { href, label: 'Open prefix in IPAM' };
  },
  [BOOT_CODE.bridgeNotAnswering]: ({ zoneId, api }) => {
    const href = api.hrefs.zone(zoneId);
    return href === null ? null : { href, label: "Open the zone's zone controllers" };
  },
};

export function OnboardingFindingLink({ finding, zoneId }: { finding: BootReadinessFinding; zoneId: string }) {
  const api = useDiagnosticsApi();
  // the finding list already links a prefix code to its DHCP settings; a code renders one link at most
  if (PREFIX_FINDING_CODES.includes(finding.code)) return null;
  const link = FINDING_LINKS[finding.code]?.({ finding, zoneId, api }) ?? null;
  if (link === null) return null;
  return (
    <Link to={link.href} className="text-sm underline">
      {link.label}
    </Link>
  );
}

export function ZoneBootReadinessCard({ zoneId }: { zoneId: string }) {
  const { zoneReadiness } = useDiagnosticsApi();
  if (zoneReadiness === undefined) return null;
  return <ZoneReadiness zoneId={zoneId} read={zoneReadiness} />;
}

function ZoneReadiness({ zoneId, read }: { zoneId: string; read: (zoneId: string) => Promise<ZoneBootReadiness> }) {
  const query = useQuery({
    queryKey: diagnosticsKeys.zoneReadiness(zoneId),
    queryFn: () => read(zoneId),
    refetchInterval: BOOT_TRAIL_POLL_MS,
  });
  const readiness = query.data ?? null;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <CardTitle className="flex items-center gap-2">
          <Radar className="h-5 w-5" />
          Zone boot readiness
        </CardTitle>
        {readiness !== null && (
          <span className="text-muted-foreground flex items-center gap-1 text-xs whitespace-nowrap">
            Checked {relativeTime(readiness.evaluated.checkedAt, Date.now())} ·
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={() => query.refetch()}
            >
              Re-check
            </Button>
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {query.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : query.isError ? (
          <p className="text-muted-foreground">
            {isForbiddenError(query.error) ? PREFIX_CHECKS_FORBIDDEN_MESSAGE : READINESS_UNAVAILABLE_MESSAGE}
          </p>
        ) : readiness === null ? null : (
          <ZoneReadinessBody zoneId={zoneId} readiness={readiness} />
        )}
      </CardContent>
    </Card>
  );
}

function ZoneReadinessBody({ zoneId, readiness }: { zoneId: string; readiness: ZoneBootReadiness }) {
  const { gates, hrefs } = useDiagnosticsApi();
  const verdict = zoneReadinessVerdict(readiness);
  const zoneHref = hrefs.zone(zoneId);
  const online = readiness.bridges.filter((bridge) => bridge.online).length;
  const prefixChecks = readiness.evaluated.gateway ? readiness.prefixes.length : 0;
  const findingList = (
    <BootFindingList
      findings={readiness.findings}
      bootExpected={null}
      canOpenPrefix={gates.can('prefix.open')}
      emptyText={verdictLine(verdict)}
      linkFor={(finding) => <OnboardingFindingLink finding={finding} zoneId={zoneId} />}
    />
  );

  return (
    <>
      <p className="font-medium">{verdictLine(verdict)}</p>
      {verdict.kind === 'noZctrl' && zoneHref !== null && (
        <Link to={zoneHref} className="underline">
          Open the zone&apos;s zone controllers
        </Link>
      )}
      {readiness.bridges.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {readiness.bridges.map((zctrl) => (
            <li key={zctrl.instanceId}>
              <Badge variant="outline">{zoneControllerChipLabel(zctrl)}</Badge>
            </li>
          ))}
        </ul>
      )}
      {verdict.kind === 'blocked' ? (
        findingList
      ) : readiness.findings.length > 0 ? (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="link" size="sm" className="h-auto p-0">
              {`Show ${readiness.findings.length} ${readiness.findings.length === 1 ? 'finding' : 'findings'}`}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>{findingList}</CollapsibleContent>
        </Collapsible>
      ) : null}
      <p className="text-muted-foreground text-xs">
        {`Evaluated: zone controller presence ${online} of ${readiness.bridges.length} · prefix checks ${prefixChecks} of ${readiness.prefixes.length}`}
      </p>
    </>
  );
}
