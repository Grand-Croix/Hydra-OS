import { Check, CircleDashed, Loader2, RefreshCw, X, type LucideIcon } from 'lucide-react';

import type { CommissioningScanProgress, ScanSubnetState } from '@repo/api-client';

import { Button } from '@repo/ui/components/button';
import { formatDuration } from '@repo/utils';
import { relativeTime } from '../../hooks/health-copy';
import { DeadlineCountdown, useNow } from '../saga-step-timeline';

import { pluralize, SCAN_STUCK_GRACE_MS, subnetFailure, type ScanRun, type ScanSummary } from './model';

/** The client clock a running scan renders its timers against; settled rows need none. */
type Clock = { now: number; runStartedAtMs: number };

function elapsedSeconds(sinceMs: number, now: number): number {
  return Math.max(0, Math.floor((now - sinceMs) / 1000));
}

function placeholderStates(subnets: string[]): ScanSubnetState[] {
  return subnets.map((subnet) => ({
    subnet,
    status: 'queued',
    startedAtMs: null,
    runningAtMs: null,
    deadlineAtMs: null,
    budgetMs: null,
    completedAtMs: null,
    hostsFound: null,
    knownDevices: null,
    newDevices: null,
    error: null,
  }));
}

/** `live` marks the states the zone controller is still working on: they carry a timer and can go stuck. */
const SUBNET_STATUS: Record<
  ScanSubnetState['status'],
  { Icon: LucideIcon; iconClass: string; live: boolean; sentence: (state: ScanSubnetState) => string }
> = {
  queued: {
    Icon: CircleDashed,
    iconClass: 'text-muted-foreground',
    live: false,
    sentence: () => 'Queued · waiting for the zone controller',
  },
  discovering: {
    Icon: Loader2,
    iconClass: 'animate-spin',
    live: true,
    sentence: () => 'Discovering hosts',
  },
  probing: { Icon: Loader2, iconClass: 'animate-spin', live: true, sentence: () => 'Probing hosts' },
  complete: {
    Icon: Check,
    iconClass: 'text-green-600 dark:text-green-400',
    live: false,
    sentence: (state) => `${pluralize(state.hostsFound ?? 0, 'host')} answered`,
  },
  failed: { Icon: X, iconClass: 'text-destructive', live: false, sentence: (state) => subnetFailure(state).spec.title },
};

function isStuck(state: ScanSubnetState, now: number): boolean {
  return (
    SUBNET_STATUS[state.status].live && state.deadlineAtMs !== null && now > state.deadlineAtMs + SCAN_STUCK_GRACE_MS
  );
}

function subnetSentence(state: ScanSubnetState): string {
  return SUBNET_STATUS[state.status].sentence(state);
}

function summaryLine(summary: ScanSummary): string {
  const failed = summary.subnets.filter((s) => s.status === 'failed').length;
  return [
    `Scanned ${pluralize(summary.subnetsTotal, 'subnet')} in ${formatDuration(Math.round(summary.durationMs / 1000))}`,
    `${pluralize(summary.hostsTotal, 'host')} answered`,
    `${summary.newDevices} new, ${summary.knownDevices} already registered`,
    ...(failed > 0 ? [`${pluralize(failed, 'subnet')} failed`] : []),
  ].join(' · ');
}

function StatusIcon({ status }: { status: ScanSubnetState['status'] }) {
  const { Icon, iconClass } = SUBNET_STATUS[status];
  return <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} aria-hidden />;
}

function SubnetTimer({ state, clock }: { state: ScanSubnetState; clock: Clock }) {
  if (!SUBNET_STATUS[state.status].live) return null;
  if (state.deadlineAtMs !== null) {
    return (
      <span className="text-muted-foreground">
        <DeadlineCountdown deadlineAtMs={state.deadlineAtMs} />
        {state.budgetMs !== null && ` of ${formatDuration(Math.round(state.budgetMs / 1000))}`}
      </span>
    );
  }
  const since = state.runningAtMs ?? state.startedAtMs ?? clock.runStartedAtMs;
  return (
    <time dateTime={new Date(since).toISOString()} className="text-muted-foreground tabular-nums">
      running for {formatDuration(elapsedSeconds(since, clock.now))}
    </time>
  );
}

function StuckLine({ deadlineAtMs, now }: { deadlineAtMs: number; now: number }) {
  return (
    <p className="basis-full pl-6 text-amber-700 dark:text-amber-400">
      The zone controller has not reported this subnet for{' '}
      <time dateTime={new Date(deadlineAtMs).toISOString()} className="tabular-nums">
        {formatDuration(elapsedSeconds(deadlineAtMs, now))}
      </time>{' '}
      past its budget
    </p>
  );
}

function FailureDetail({
  state,
  onRescanSubnet,
  rescanDisabled,
}: {
  state: ScanSubnetState;
  onRescanSubnet: (subnet: string) => void;
  rescanDisabled: boolean;
}) {
  const { spec } = subnetFailure(state);
  return (
    <div className="basis-full space-y-1.5 pl-6">
      <p className="text-muted-foreground">{spec.remedy}</p>
      {state.error !== null && <p className="font-mono text-xs break-all">{state.error.message}</p>}
      <Button
        variant="outline"
        size="sm"
        aria-label={`Rescan ${state.subnet}`}
        title={rescanDisabled ? 'Wait for the current scan to finish' : undefined}
        disabled={rescanDisabled}
        onClick={() => onRescanSubnet(state.subnet)}
      >
        <RefreshCw className="mr-1 h-3 w-3" aria-hidden />
        Rescan this subnet
      </Button>
    </div>
  );
}

function SubnetRow({
  state,
  clock,
  onRescanSubnet,
}: {
  state: ScanSubnetState;
  clock: Clock | null;
  onRescanSubnet: (subnet: string) => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <StatusIcon status={state.status} />
      <span className="font-mono text-xs">{state.subnet}</span>
      <span aria-hidden>·</span>
      <span>{subnetSentence(state)}</span>
      {clock !== null && <SubnetTimer state={state} clock={clock} />}
      {clock !== null && state.deadlineAtMs !== null && isStuck(state, clock.now) && (
        <StuckLine deadlineAtMs={state.deadlineAtMs} now={clock.now} />
      )}
      {state.status === 'failed' && (
        <FailureDetail state={state} onRescanSubnet={onRescanSubnet} rescanDisabled={clock !== null} />
      )}
    </li>
  );
}

function RunningScan({
  run,
  progress,
  now,
  onRescanSubnet,
  onAbandon,
}: {
  run: ScanRun;
  progress: CommissioningScanProgress | null;
  now: number;
  onRescanSubnet: (subnet: string) => void;
  onAbandon: () => void;
}) {
  const subnets = progress?.subnets ?? placeholderStates(run.subnets);
  const clock: Clock = { now, runStartedAtMs: Date.parse(run.startedAt) };
  const stuck = subnets.some((state) => isStuck(state, now));
  return (
    <section aria-label="Scan progress" aria-busy className="space-y-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-2">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
        <span>Scanning {pluralize(subnets.length, 'subnet')}</span>
        <span aria-hidden>·</span>
        <time dateTime={run.startedAt} className="text-muted-foreground tabular-nums">
          {formatDuration(elapsedSeconds(clock.runStartedAtMs, now))} elapsed
        </time>
      </p>
      {/* the visible rows tick every second, so the announcer is a separate list: a state change is spoken once, a tick never */}
      <ul role="status" aria-live="polite" className="sr-only">
        {subnets.map((state) => (
          <li key={state.subnet}>
            {state.subnet}: {subnetSentence(state)}
          </li>
        ))}
      </ul>
      <ul aria-label="Subnets" className="space-y-1.5">
        {subnets.map((state) => (
          <SubnetRow key={state.subnet} state={state} clock={clock} onRescanSubnet={onRescanSubnet} />
        ))}
      </ul>
      {stuck && (
        <div className="space-y-1 pt-1">
          <Button variant="outline" size="sm" onClick={onAbandon}>
            Start over
          </Button>
          <p className="text-muted-foreground text-xs">
            Stops waiting for this scan so a new one can start. The zone controller may still finish the old scan; its
            result will not be shown.
          </p>
        </div>
      )}
    </section>
  );
}

function ScanSummaryView({
  summary,
  hasScannedRows,
  now,
  onRescanSubnet,
}: {
  summary: ScanSummary;
  /** Without a scanned row left, the counts describe a past scan rather than the table below. */
  hasScannedRows: boolean;
  now: number;
  onRescanSubnet: (subnet: string) => void;
}) {
  const failed = summary.subnets.filter((state) => state.status === 'failed');
  return (
    <section aria-label="Scan summary" className="space-y-2 text-sm">
      <p className="text-muted-foreground">
        {!hasScannedRows && 'Last scan: '}
        {summaryLine(summary)} · finished{' '}
        <time dateTime={summary.finishedAt}>{relativeTime(summary.finishedAt, now)}</time>
      </p>
      {failed.length > 0 && (
        <ul aria-label="Failed subnets" className="space-y-1.5">
          {failed.map((state) => (
            <SubnetRow key={state.subnet} state={state} clock={null} onRescanSubnet={onRescanSubnet} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function ScanProgress({
  run,
  progress,
  summary,
  scanError,
  hasScannedRows,
  onRescanSubnet,
  onAbandon,
}: {
  run: ScanRun | null;
  progress: CommissioningScanProgress | null;
  summary: ScanSummary | null;
  scanError: string | null;
  hasScannedRows: boolean;
  onRescanSubnet: (subnet: string) => void;
  onAbandon: () => void;
}) {
  const running = run !== null && scanError === null;
  const now = useNow(running);
  if (scanError === null && run === null && summary === null) return null;
  return (
    <div className="space-y-3">
      {scanError !== null && (
        <p role="alert" className="text-destructive bg-destructive/10 rounded-md p-3 text-sm">
          Scan failed: {scanError}
        </p>
      )}
      {running && run !== null && (
        <RunningScan run={run} progress={progress} now={now} onRescanSubnet={onRescanSubnet} onAbandon={onAbandon} />
      )}
      {run === null && summary !== null && (
        <ScanSummaryView summary={summary} hasScannedRows={hasScannedRows} now={now} onRescanSubnet={onRescanSubnet} />
      )}
    </div>
  );
}
