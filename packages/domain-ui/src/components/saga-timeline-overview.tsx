import { Button } from '@repo/ui/components/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { cn } from '@repo/ui/utils';
import { stepGroupLabel, type StepExecution, type TimelineRun, type TimelineStep } from '@repo/utils';
import { Timer } from 'lucide-react';
import { Fragment, useId, useState } from 'react';
import {
  axisPercent,
  BAR_CLASS,
  BudgetTrack,
  elapsedText,
  executionEndMs,
  formatStepMs,
  LIVE_GLIDE,
  runAxis,
  stepLabel,
  type RunAxis,
} from './saga-step-row';
import { formatLiveMs } from './step-clock';
import { STEP_STATUS, stepVisualStatus } from './step-icon';

const TICK_STEPS_S = [30, 60, 120, 300, 600, 900, 1800, 3600];
const MAX_TICKS = 8;
const SERIAL_BINS = 120;
const TIMELINE_FOLDED_KEY = 'job-detail-timeline-folded';

function readTimelineFolded(): boolean {
  try {
    return localStorage.getItem(TIMELINE_FOLDED_KEY) === 'true';
  } catch {
    return false;
  }
}

function storeTimelineFolded(folded: boolean): void {
  try {
    localStorage.setItem(TIMELINE_FOLDED_KEY, String(folded));
  } catch (error) {
    console.info('Failed to persist the timeline fold', error);
  }
}

const LANE_GRID = 'grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2 @3xl:grid-cols-[12rem_minmax(0,1fr)]';

export function axisTicks(axis: RunAxis): number[] {
  const spanS = axis.spanMs / 1000;
  const fits = (step: number) => Math.floor(spanS / step) + 1 <= MAX_TICKS;
  const step = TICK_STEPS_S.find(fits) ?? Math.ceil(spanS / (MAX_TICKS - 1) / 3600) * 3600;
  const ticks: number[] = [];
  for (let seconds = 0; seconds <= spanS; seconds += step) ticks.push(seconds);
  return ticks;
}

function tickLabel(seconds: number): string {
  if (seconds === 0) return '0';
  if (seconds < 60) return `${seconds}s`;
  const rest = seconds % 60;
  return rest === 0 ? `${seconds / 60}m` : `${Math.floor(seconds / 60)}m ${rest}s`;
}

// one tick per occupied bin keeps a busy console readable
export function serialTickOffsets(times: readonly number[], axis: RunAxis): number[] {
  const bins = new Set<number>();
  for (const time of times) {
    const offset = time - axis.startMs;
    if (offset < 0 || offset > axis.spanMs) continue;
    bins.add(Math.min(SERIAL_BINS - 1, Math.floor((offset / axis.spanMs) * SERIAL_BINS)));
  }
  return [...bins].sort((a, b) => a - b).map((bin) => (bin / SERIAL_BINS) * axis.spanMs);
}

function NowLine({ axis, now }: { axis: RunAxis; now: number }) {
  return (
    <span
      data-now
      aria-hidden
      className={cn('bg-status-info absolute inset-y-0 w-px', LIVE_GLIDE)}
      style={{ left: axisPercent(now - axis.startMs, axis) }}
    />
  );
}

function segmentLabel(step: TimelineStep, execution: StepExecution, duration: string): string {
  const attempt = step.attemptCount > 1 ? ` · attempt ${execution.attempt + 1}` : '';
  return `${stepLabel(step)} · ${duration} · ${STEP_STATUS[stepVisualStatus(execution.status)].word}${attempt}`;
}

function StepSegments({
  step,
  axis,
  now,
  selected,
  onSelect,
}: {
  step: TimelineStep;
  axis: RunAxis;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      {step.executions.map((execution, index) => {
        const startMs = Date.parse(execution.startedAt);
        const endMs = executionEndMs(execution, axis, now);
        const duration =
          execution.endedAt === null ? formatLiveMs(endMs - startMs) : formatStepMs(Math.max(0, endMs - startMs));
        // a running segment remounts when the axis rescales, so it snaps with the finished segments instead of gliding
        const key = execution.status === 'running' ? `${index}:${axis.spanMs}` : String(index);
        return (
          <Fragment key={key}>
            <BudgetTrack execution={execution} axis={axis} />
            <Tooltip>
              <TooltipTrigger delay={150} asChild>
                {/* the trailing border cuts adjacent steps apart, so a lane reads as its steps and not one bar */}
                <button
                  type="button"
                  data-step-segment
                  aria-label={`${stepLabel(step)}, ${duration}`}
                  aria-pressed={selected}
                  onClick={onSelect}
                  className={cn(
                    'border-background absolute inset-y-0 min-w-1 rounded-sm border-r hover:brightness-110',
                    'focus-visible:ring-accent focus-visible:ring-2 focus-visible:outline-none',
                    BAR_CLASS[execution.status],
                    execution.status === 'running' && LIVE_GLIDE,
                    selected && 'ring-accent ring-2',
                  )}
                  style={{ left: axisPercent(startMs - axis.startMs, axis), width: axisPercent(endMs - startMs, axis) }}
                />
              </TooltipTrigger>
              <TooltipContent>{segmentLabel(step, execution, duration)}</TooltipContent>
            </Tooltip>
          </Fragment>
        );
      })}
    </>
  );
}

export interface SagaTimelineOverviewProps {
  run: TimelineRun;
  now: number;
  /** Capture times of the serial console lines in epoch milliseconds; omitted for a job without a device. */
  serialTimes?: readonly number[];
  selectedStepKey: string | null;
  onSelectStep: (stepKey: string) => void;
}

export function SagaTimelineOverview({
  run,
  now,
  serialTimes,
  selectedStepKey,
  onSelectStep,
}: SagaTimelineOverviewProps) {
  const [folded, setFolded] = useState(readTimelineFolded);
  const lanesId = useId();
  const axis = runAxis(run, now);
  if (axis === null) return null;
  const lanes = run.planned
    ? run.groups.map((group) => ({
        key: group.key,
        label: group.id === null ? 'Steps' : stepGroupLabel(group.id),
        steps: group.steps,
      }))
    : [{ key: `${run.key}:steps`, label: 'Steps', steps: run.steps }];
  const live = run.status === 'running';
  const elapsed = elapsedText(run, now);
  return (
    <section aria-label="Timeline" className="border-border-dim @container border-b pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Timer className="h-3.5 w-3.5" aria-hidden />
          Timeline
        </span>
        <span className="flex items-center gap-2">
          <span className="text-text-muted text-xs tabular-nums">
            {elapsed}
            {!folded && ' · select a bar to link its step'}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2"
            aria-label={folded ? 'Show the timeline' : 'Hide the timeline'}
            aria-expanded={!folded}
            aria-controls={lanesId}
            onClick={() => {
              setFolded(!folded);
              storeTimelineFolded(!folded);
            }}
          >
            {folded ? 'Show' : 'Hide'}
          </Button>
        </span>
      </div>
      <div id={lanesId} hidden={folded} className="mt-1.5 space-y-0.5">
        <div className={LANE_GRID} aria-hidden>
          <span />
          <span className="text-text-dim relative block h-3.5 text-[10px] tabular-nums">
            {axisTicks(axis).map((seconds) => (
              <span
                key={seconds}
                className="absolute -translate-x-1/2"
                style={{ left: axisPercent(seconds * 1000, axis) }}
              >
                {tickLabel(seconds)}
              </span>
            ))}
          </span>
        </div>
        {lanes.map((lane) => (
          <div key={lane.key} className={LANE_GRID}>
            <span className="text-text-muted flex min-w-0 items-baseline gap-1 text-xs leading-3.5">
              <span className="truncate">{lane.label}</span>
              <span className="text-text-dim tabular-nums" data-lane-count>
                {lane.steps.length}
                <span className="sr-only">{lane.steps.length === 1 ? ' step' : ' steps'}</span>
              </span>
            </span>
            <span className="bg-bg-secondary/60 relative block h-3 rounded-sm">
              {lane.steps.map((step) => (
                <StepSegments
                  key={step.key}
                  step={step}
                  axis={axis}
                  now={now}
                  selected={step.key === selectedStepKey}
                  onSelect={() => onSelectStep(step.key)}
                />
              ))}
              {live && <NowLine key={axis.spanMs} axis={axis} now={now} />}
            </span>
          </div>
        ))}
        {serialTimes !== undefined && (
          <div className={LANE_GRID} aria-hidden>
            <span className="text-text-muted text-xs leading-3.5">Serial</span>
            <span className="bg-bg-secondary/60 relative block h-3 rounded-sm">
              {serialTickOffsets(serialTimes, axis).map((offset) => (
                <span
                  key={offset}
                  data-serial-tick
                  className="bg-text-dim absolute inset-y-0.5 w-px"
                  style={{ left: axisPercent(offset, axis) }}
                />
              ))}
              {live && <NowLine key={axis.spanMs} axis={axis} now={now} />}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
