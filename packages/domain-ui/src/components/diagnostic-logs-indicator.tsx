import { cn } from '@repo/ui/utils';
import { isRecord } from '@repo/utils';

export type PendingDiagnosticLevel = 'fail' | 'warn';

export interface OpenDiagnosticLogs {
  level: PendingDiagnosticLevel;
  reviewed: boolean;
}

interface ReviewableDiagnostic {
  data?: unknown;
  acknowledgedAt: string | null;
  completedAt: string | null;
}

function openReportLevel(diagnostic: ReviewableDiagnostic): PendingDiagnosticLevel | null {
  if (diagnostic.completedAt !== null || !isRecord(diagnostic.data)) return null;
  if (diagnostic.data.source !== 'brokkr-support') return null;
  const level = diagnostic.data.verdict_level;
  return level === 'fail' || level === 'warn' ? level : null;
}

export function openDiagnosticLogs(diagnostics: readonly ReviewableDiagnostic[]): OpenDiagnosticLogs | null {
  let worst: PendingDiagnosticLevel | null = null;
  let reviewed = true;
  for (const diagnostic of diagnostics) {
    const level = openReportLevel(diagnostic);
    if (!level) continue;
    worst = worst === 'fail' || level === 'fail' ? 'fail' : 'warn';
    reviewed = reviewed && diagnostic.acknowledgedAt !== null;
  }
  return worst ? { level: worst, reviewed } : null;
}

export function pendingDiagnosticLevel(diagnostics: readonly ReviewableDiagnostic[]): PendingDiagnosticLevel | null {
  return openDiagnosticLogs(diagnostics.filter((diagnostic) => diagnostic.acknowledgedAt === null))?.level ?? null;
}

export type DiagnosticLogsIndicatorVariant = 'received' | 'sent' | 'reviewed';

const LABELS: Record<DiagnosticLogsIndicatorVariant, Record<PendingDiagnosticLevel, string>> = {
  received: { fail: 'Failure reported', warn: 'Warning reported' },
  sent: { fail: 'Failure report sent', warn: 'Warning report sent' },
  reviewed: { fail: 'Reviewed by support', warn: 'Reviewed by support' },
};

export function DiagnosticLogsIndicator({
  level,
  variant = 'received',
  compact = false,
}: {
  level: PendingDiagnosticLevel;
  variant?: DiagnosticLogsIndicatorVariant;
  compact?: boolean;
}) {
  const label = LABELS[variant][level];
  const dot = level === 'fail' ? 'bg-red-500' : 'bg-amber-500';
  const blinking = variant !== 'reviewed';
  return (
    <span
      role="status"
      title={compact ? label : undefined}
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        !blinking ? 'text-muted-foreground' : level === 'fail' ? 'text-red-500' : 'text-amber-500',
      )}
    >
      <span className="relative flex h-2.5 w-2.5">
        {blinking && (
          <span
            className={cn('absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping', dot)}
          />
        )}
        <span className={cn('relative inline-flex h-2.5 w-2.5 rounded-full', dot)} />
      </span>
      <span className={compact ? 'sr-only' : undefined}>{label}</span>
    </span>
  );
}

export function CustomerDiagnosticLogsIndicator({ logs, compact }: { logs: OpenDiagnosticLogs; compact?: boolean }) {
  return <DiagnosticLogsIndicator level={logs.level} variant={logs.reviewed ? 'reviewed' : 'sent'} compact={compact} />;
}

export function AdminDiagnosticLogsIndicator({ logs, compact }: { logs: OpenDiagnosticLogs; compact?: boolean }) {
  return (
    <DiagnosticLogsIndicator level={logs.level} variant={logs.reviewed ? 'reviewed' : 'received'} compact={compact} />
  );
}
