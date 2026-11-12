import { Tooltip, TooltipContent, TooltipTrigger } from '@repo/ui/components/tooltip';
import { cn } from '@repo/ui/utils';
import type { TimelineStatus } from '@repo/utils';
import {
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  CircleStop,
  CircleX,
  Loader2,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';

// 'retried' and 'pending' are domain-ui-only: the fold never emits them as TimelineStatus
export type StepVisualStatus = TimelineStatus | 'retried' | 'pending';

export interface StepStatusVisual {
  word: string;
  /** One sentence on what the status means, shown on hover and read with the word. */
  meaning: string;
  icon: LucideIcon;
  className: string;
}

// an activity spinner keeps turning under reduced motion, as the platform's own spinners do
export const STEP_STATUS: Record<StepVisualStatus, StepStatusVisual> = {
  complete: { word: 'Done', meaning: 'completed successfully', icon: CircleCheck, className: 'text-status-online' },
  running: { word: 'Running', meaning: 'in progress now', icon: Loader2, className: 'text-status-info animate-spin' },
  failed: {
    word: 'Failed',
    meaning: 'ended with an error; see its row for details',
    icon: CircleX,
    className: 'text-status-offline',
  },
  retried: {
    word: 'Retried',
    meaning: 'this attempt failed and was run again',
    icon: RotateCcw,
    className: 'text-status-warning',
  },
  stopped: {
    word: 'Stopped',
    meaning: 'interrupted before it finished',
    icon: CircleStop,
    className: 'text-text-muted',
  },
  skipped: {
    word: 'Skipped',
    meaning: 'deliberately not run; see its row for the reason',
    icon: CircleSlash,
    className: 'text-text-muted',
  },
  waiting: {
    word: 'Waiting',
    meaning: 'blocked on something outside the step; not running yet',
    icon: CircleDot,
    className: 'text-status-info',
  },
  pending: { word: 'Pending', meaning: 'not started yet', icon: CircleDashed, className: 'text-text-dim' },
  upcoming: {
    word: 'Upcoming',
    meaning: 'not started yet; waits for the earlier steps',
    icon: CircleDashed,
    className: 'text-text-dim',
  },
  not_run: {
    word: 'Not run',
    meaning: 'the run ended before this step was reached',
    icon: CircleDashed,
    className: 'text-text-dim',
  },
};

const VISUAL_STATUSES: ReadonlySet<string> = new Set(Object.keys(STEP_STATUS));

function isVisualStatus(status: string): status is StepVisualStatus {
  return VISUAL_STATUSES.has(status);
}

// commissioning reports pending for a step that has not started; any other unknown status reads as upcoming
export function stepVisualStatus(status: string): StepVisualStatus {
  return isVisualStatus(status) ? status : 'upcoming';
}

/** The one string the tooltip shows and the screen reader hears, so the two never disagree. */
export function stepStatusLabel(status: string): string {
  const { word, meaning } = STEP_STATUS[stepVisualStatus(status)];
  return `${word} — ${meaning}`;
}

export interface StepIconProps {
  status: string;
  size?: number;
  className?: string;
  /** False inside a button: a tabindex descendant is invalid HTML there, and the button's name carries the label. */
  focusable?: boolean;
}

export function StepIcon({ status, size = 16, className, focusable = true }: StepIconProps) {
  const visual = STEP_STATUS[stepVisualStatus(status)];
  const Icon = visual.icon;
  const label = stepStatusLabel(status);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={focusable ? 0 : undefined}
          className={cn(
            'focus-visible:ring-accent inline-flex shrink-0 rounded-sm focus-visible:ring-2 focus-visible:outline-none',
            className,
          )}
        >
          <Icon size={size} aria-hidden className={visual.className} />
          <span className="sr-only">{label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
