import { cn } from '@repo/ui/utils';
import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleStop,
  CircleX,
  Loader2,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';

export type StepVisualStatus =
  | 'complete'
  | 'running'
  | 'failed'
  | 'retried'
  | 'stopped'
  | 'waiting'
  | 'pending'
  | 'upcoming'
  | 'not_run';

// an activity spinner keeps turning under reduced motion, as the platform's own spinners do
export const STEP_STATUS: Record<StepVisualStatus, { word: string; icon: LucideIcon; className: string }> = {
  complete: { word: 'Done', icon: CircleCheck, className: 'text-status-online' },
  running: { word: 'Running', icon: Loader2, className: 'text-status-info animate-spin' },
  failed: { word: 'Failed', icon: CircleX, className: 'text-status-offline' },
  retried: { word: 'Retried', icon: RotateCcw, className: 'text-status-warning' },
  stopped: { word: 'Stopped', icon: CircleStop, className: 'text-text-muted' },
  waiting: { word: 'Waiting', icon: CircleDot, className: 'text-status-info' },
  pending: { word: 'Pending', icon: CircleDashed, className: 'text-text-dim' },
  upcoming: { word: 'Upcoming', icon: CircleDashed, className: 'text-text-dim' },
  not_run: { word: 'Not run', icon: CircleDashed, className: 'text-text-dim' },
};

const VISUAL_STATUSES: ReadonlySet<string> = new Set(Object.keys(STEP_STATUS));

function isVisualStatus(status: string): status is StepVisualStatus {
  return VISUAL_STATUSES.has(status);
}

// commissioning reports pending for a step that has not started; any other unknown status reads as upcoming
export function stepVisualStatus(status: string): StepVisualStatus {
  return isVisualStatus(status) ? status : 'upcoming';
}

export function StepIcon({ status, size = 16, className }: { status: string; size?: number; className?: string }) {
  const visual = STEP_STATUS[stepVisualStatus(status)];
  const Icon = visual.icon;
  return (
    <span className={cn('inline-flex shrink-0', className)}>
      <Icon size={size} aria-hidden className={visual.className} />
      <span className="sr-only">{visual.word}</span>
    </span>
  );
}
