import { Badge, type BadgeProps } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@repo/ui/components/collapsible';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { cn } from '@repo/ui/utils';
import {
  stepGroupLabel,
  type RunStatus,
  type SagaTimelineFold,
  type TimelineGroup,
  type TimelineRun,
  type TimelineStatus,
  type TimelineStep,
} from '@repo/utils';
import { ChevronRight, ListChecks } from 'lucide-react';
import { useEffect, useState } from 'react';
import { elapsedText, runAxis, SagaStepRow, stepLabel, type RunAxis } from './saga-step-row';
import { useNow } from './step-clock';
import { StepIcon, stepStatusLabel } from './step-icon';

export { DeadlineCountdown, useNow } from './step-clock';

export const RUN_BADGE: Record<RunStatus, { label: string; variant: NonNullable<BadgeProps['variant']> }> = {
  running: { label: 'Running', variant: 'info' },
  failed: { label: 'Failed', variant: 'destructive' },
  stopped: { label: 'Stopped', variant: 'outline' },
  complete: { label: 'Done', variant: 'success' },
};

export const PIP_CLASS: Record<TimelineStatus, string> = {
  complete: 'bg-status-online',
  running: 'bg-status-info',
  waiting: 'bg-status-info/50',
  failed: 'bg-status-offline',
  stopped: 'bg-text-muted',
  skipped: 'border-text-muted border',
  upcoming: 'border-text-dim border',
  not_run: 'bg-text-dim/30',
};

export interface SagaStepTimelineProps {
  timeline: SagaTimelineFold;
  truncated?: boolean;
  cap?: number;
  /** Renter view: no results, raw JSON or log links. */
  redact?: boolean;
  /** A focus block above already states the failure reason and the running budget. */
  focusShown?: boolean;
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string) => void;
}

interface RowState {
  axis: RunAxis | null;
  now: number;
  redact: boolean;
  focusShown: boolean;
  selectedStepKey: string | null;
  onSelectStep: ((stepKey: string) => void) | undefined;
  isExpanded: (step: TimelineStep) => boolean;
  toggle: (step: TimelineStep) => void;
}

export function SagaStepTimeline({
  timeline,
  truncated = false,
  cap = 0,
  redact = false,
  focusShown = false,
  selectedStepKey = null,
  onSelectStep,
}: SagaStepTimelineProps) {
  // a running run keeps the clock on through the gap between two steps, where no step is running
  const now = useNow(timeline.runs.some((run) => run.status === 'running'));
  return (
    <div className="@container space-y-4">
      {timeline.runs.map((run, index) => (
        <RunSection
          key={run.key}
          run={run}
          label={timeline.runs.length > 1 ? run.sagaName : 'Steps'}
          now={now}
          redact={redact}
          // the focus block describes the newest run only
          focusShown={focusShown && index === timeline.runs.length - 1}
          selectedStepKey={selectedStepKey}
          onSelectStep={onSelectStep}
        />
      ))}
      {truncated && (
        <p className="text-text-muted text-sm">Showing the first {cap} events; newer events are omitted.</p>
      )}
    </div>
  );
}

function detailOpenByDefault(step: TimelineStep): boolean {
  return step.status === 'failed' || step.executions.length > 1;
}

function groupOpenByDefault(group: TimelineGroup, selectedStepKey: string | null): boolean {
  if (group.status === 'failed' || group.status === 'stopped' || group.status === 'running') return true;
  return group.steps.some((step) => step.executions.length > 1 || step.key === selectedStepKey);
}

function liveMessage(run: TimelineRun): string {
  const current = run.running ?? run.failed ?? run.stopped;
  if (current === null) return run.status === 'complete' ? `All ${run.steps.length} steps done` : '';
  return `Step ${run.steps.indexOf(current) + 1} of ${run.steps.length} ${current.status}: ${stepLabel(current)}`;
}

function groupMeta(group: TimelineGroup, now: number): string {
  if (group.status === 'upcoming') return `${group.steps.length} to run`;
  if (group.status === 'not_run') return `${group.steps.length} not run`;
  if (group.status === 'skipped') return `${group.steps.length} skipped`;
  const elapsed = elapsedText(group, now);
  return `${group.doneCount} of ${group.steps.length} done${elapsed === null ? '' : ` · ${elapsed}`}`;
}

// one pip per step, so a folded group shows how many steps it holds and how far they got
function StepStrip({ steps }: { steps: readonly TimelineStep[] }) {
  return (
    <span aria-hidden className="flex min-w-0 flex-wrap items-center gap-0.5">
      {steps.map((step) => (
        <Tooltip key={step.key}>
          <TooltipTrigger asChild>
            <span data-step-pip={step.status} className={cn('h-1.5 w-2.5 rounded-full', PIP_CLASS[step.status])} />
          </TooltipTrigger>
          <TooltipContent>{`${stepLabel(step)} · ${stepStatusLabel(step.status)}`}</TooltipContent>
        </Tooltip>
      ))}
    </span>
  );
}

interface RunSectionProps {
  run: TimelineRun;
  label: string;
  now: number;
  redact: boolean;
  focusShown: boolean;
  selectedStepKey: string | null;
  onSelectStep: ((stepKey: string) => void) | undefined;
}

function RunSection({ run, label, now, redact, focusShown, selectedStepKey, onSelectStep }: RunSectionProps) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [openDetails, setOpenDetails] = useState<Record<string, boolean>>({});
  const selectedGroupKey = run.groups.find((group) => group.steps.some((step) => step.key === selectedStepKey))?.key;

  // a step picked from the overview or the log opens its folded group
  useEffect(() => {
    if (selectedGroupKey === undefined) return;
    setOpenGroups((previous) =>
      previous[selectedGroupKey] === false ? { ...previous, [selectedGroupKey]: true } : previous,
    );
  }, [selectedStepKey, selectedGroupKey]);

  // a group the rail opened stays open once its steps finish, so the rows a reader is on do not fold away
  useEffect(() => {
    setOpenGroups((previous) => {
      const opened = run.groups.filter(
        (group) => previous[group.key] === undefined && groupOpenByDefault(group, selectedStepKey),
      );
      if (opened.length === 0) return previous;
      return { ...previous, ...Object.fromEntries(opened.map((group) => [group.key, true])) };
    });
  }, [run.groups, selectedStepKey]);

  const isGroupOpen = (group: TimelineGroup) => openGroups[group.key] ?? groupOpenByDefault(group, selectedStepKey);
  const allOpen = run.groups.every(isGroupOpen);
  const elapsed = elapsedText(run, now);
  const badge = RUN_BADGE[run.status];
  const count = run.planned
    ? `${run.doneCount} of ${run.steps.length} steps`
    : `${run.steps.length} ${run.steps.length === 1 ? 'step' : 'steps'}`;
  const rows: RowState = {
    axis: runAxis(run, now),
    now,
    redact,
    focusShown,
    selectedStepKey,
    onSelectStep,
    isExpanded: (step) => openDetails[step.key] ?? detailOpenByDefault(step),
    toggle: (step) =>
      setOpenDetails((previous) => ({ ...previous, [step.key]: !(previous[step.key] ?? detailOpenByDefault(step)) })),
  };

  return (
    <section aria-label={label}>
      <div data-run-header className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <ListChecks className="h-3.5 w-3.5" aria-hidden />
          <span className="font-medium">{label}</span>
          <span className="text-text-muted tabular-nums">
            {count}
            {elapsed === null ? '' : ` · ${elapsed}`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant={badge.variant} size="sm" tabIndex={0}>
                {badge.label}
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{stepStatusLabel(run.status)}</TooltipContent>
          </Tooltip>
          {run.groups.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setOpenGroups(Object.fromEntries(run.groups.map((group) => [group.key, !allOpen])))}
            >
              {allOpen ? 'Collapse all' : 'Expand all'}
            </Button>
          )}
        </div>
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {liveMessage(run)}
      </p>
      {run.planned ? (
        <div className="divide-border-dim divide-y">
          {run.groups.map((group) => (
            <GroupSection
              key={group.key}
              group={group}
              open={isGroupOpen(group)}
              onOpenChange={(open) => setOpenGroups((previous) => ({ ...previous, [group.key]: open }))}
              rows={rows}
            />
          ))}
        </div>
      ) : (
        <StepList steps={run.steps} rows={rows} />
      )}
    </section>
  );
}

function GroupSection({
  group,
  open,
  onOpenChange,
  rows,
}: {
  group: TimelineGroup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  rows: RowState;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange}>
      <CollapsibleTrigger className="hover:bg-hover-bg/70 flex w-full items-center gap-3 rounded-sm px-1 py-2 text-left text-sm">
        <StepIcon status={group.status} size={14} focusable={false} />
        <span className="font-medium">{group.id === null ? 'Steps' : stepGroupLabel(group.id)}</span>
        <StepStrip steps={group.steps} />
        <span className="text-text-muted text-xs whitespace-nowrap tabular-nums">{groupMeta(group, rows.now)}</span>
        <ChevronRight
          aria-hidden
          className={cn('text-text-muted ml-auto h-4 w-4 transition-transform', open && 'rotate-90')}
        />
      </CollapsibleTrigger>
      {/* the shared panel stays mounted and displayed while closed; inert keeps its rows out of reach */}
      <CollapsibleContent inert={!open}>
        {/* a containing block, so the screen reader words of folded rows stay inside the fold */}
        <div className="relative pl-4">
          <StepList steps={group.steps} rows={rows} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function StepList({ steps, rows }: { steps: readonly TimelineStep[]; rows: RowState }) {
  return (
    <ol className="divide-border-dim divide-y">
      {steps.map((step) => (
        <SagaStepRow
          key={step.key}
          step={step}
          axis={rows.axis}
          now={rows.now}
          redact={rows.redact}
          focusShown={rows.focusShown}
          expanded={rows.isExpanded(step)}
          onToggle={() => rows.toggle(step)}
          selected={step.key === rows.selectedStepKey}
          onSelect={rows.onSelectStep === undefined ? undefined : () => rows.onSelectStep?.(step.key)}
        />
      ))}
    </ol>
  );
}
