import { Alert, AlertDescription } from '@repo/ui/components/alert';
import { Skeleton } from '@repo/ui/components/skeleton';
import type { JobTimelineState } from '../hooks/saga-timeline';
import { SagaStepTimeline } from './saga-step-timeline';

export const RECORDED_SAGAS_NOTE =
  'Step events are recorded for provision, reprovision, power, deprovision, inventory, benchmark and enrichment jobs. Commissioning steps are on the zone commissioning page.';

// a scroller around the pane: a containing block, so the rows' screen reader words cannot stretch the page below it,
// with each run header pinned while its steps scroll under it
export const STEPS_SCROLLER_CLASS =
  'relative h-full overflow-y-auto [&_[data-run-header]]:sticky [&_[data-run-header]]:top-0 [&_[data-run-header]]:z-10 [&_[data-run-header]]:bg-bg-primary';

export const NO_JOB_EVENTS_ACCESS_MESSAGE = 'You do not have access to job events.';
export const JOB_EVENTS_UNAVAILABLE_MESSAGE = 'Job events could not be loaded.';

export interface JobStepsPaneProps {
  state: JobTimelineState;
  /** Follows the no-events sentence; the default names the sagas that record steps. */
  emptyNote?: string;
  redact?: boolean;
  focusShown?: boolean;
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string) => void;
}

export function JobStepsPane({ state, emptyNote = RECORDED_SAGAS_NOTE, ...timeline }: JobStepsPaneProps) {
  switch (state.kind) {
    case 'loading':
      return <Skeleton className="h-40 w-full" />;
    case 'forbidden':
      return <p className="text-muted-foreground text-sm">{NO_JOB_EVENTS_ACCESS_MESSAGE}</p>;
    case 'error':
      return (
        <Alert variant="destructive">
          <AlertDescription>{JOB_EVENTS_UNAVAILABLE_MESSAGE}</AlertDescription>
        </Alert>
      );
    case 'ready':
      if (state.eventCount === 0) {
        return <p className="text-muted-foreground text-sm">No step events were recorded for this job. {emptyNote}</p>;
      }
      return <SagaStepTimeline timeline={state.timeline} truncated={state.truncated} cap={state.cap} {...timeline} />;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
}
