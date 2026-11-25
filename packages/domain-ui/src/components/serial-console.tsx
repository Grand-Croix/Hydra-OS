import { Button } from '@repo/ui/components/button';
import { Skeleton } from '@repo/ui/components/skeleton';
import { cn } from '@repo/ui/utils';
import { Link2, Radio } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { isNotFoundError } from '../hooks/api-errors';
import type { PagedLogTail } from '../hooks/use-paged-log-tail';
import { NO_JOB_LOG_ACCESS_MESSAGE } from './job-log-viewer';
import { LogStreamView, type LogFocus } from './log-stream-view';

export const SOL_LOG_ARIA_LABEL = 'Serial console output';
export const NO_SOL_LOG_MESSAGE =
  'No serial console output is stored for this job. The zone controller keeps console output for 24 hours after capture.';
export const SERIAL_CAPTURE_ENDED = 'Capture ended · kept 24 h';
export const SERIAL_COLUMNS = 80;

// xterm is the heaviest dependency here, so it loads only when a terminal renders
const SerialTerminal = lazy(() => import('./serial-terminal').then((module) => ({ default: module.SerialTerminal })));

export type SerialTail = Pick<
  PagedLogTail,
  | 'entries'
  | 'hasMore'
  | 'isFetchingMore'
  | 'loadMore'
  | 'isTailing'
  | 'isPending'
  | 'isError'
  | 'error'
  | 'isForbidden'
>;

export type SerialMode = 'live' | 'lines';

export interface SerialConsoleProps {
  tail: SerialTail;
  /** The view to show; without it the console keeps its own, starting in Live. */
  mode?: SerialMode;
  onModeChange?: (mode: SerialMode) => void;
  focus?: LogFocus;
  /** Shown in Lines mode while no step is linked. */
  linkHint?: string;
  /** Placed at the end of the header, such as the dock control. */
  actions?: ReactNode;
  fill?: boolean;
  /** Said when the tail found no stored output. */
  notFoundMessage?: string;
}

export function SerialConsole({
  tail,
  mode: controlledMode,
  onModeChange,
  focus,
  linkHint,
  actions,
  fill = false,
  notFoundMessage = NO_SOL_LOG_MESSAGE,
}: SerialConsoleProps) {
  const [ownMode, setOwnMode] = useState<SerialMode>('live');
  const mode = controlledMode ?? ownMode;
  const setMode = (next: SerialMode) => {
    setOwnMode(next);
    onModeChange?.(next);
  };

  if (tail.isForbidden) return <p className="text-muted-foreground text-sm">{NO_JOB_LOG_ACCESS_MESSAGE}</p>;
  if (tail.isError) {
    return (
      <p className="text-muted-foreground text-sm">
        {isNotFoundError(tail.error) ? notFoundMessage : 'Failed to load serial console output.'}
      </p>
    );
  }
  if (tail.isPending) return <Skeleton className="h-40 w-full" />;

  const toggle = (value: SerialMode, label: string) => (
    <Button
      type="button"
      size="sm"
      variant={mode === value ? 'secondary' : 'ghost'}
      aria-pressed={mode === value}
      onClick={() => setMode(value)}
    >
      {label}
    </Button>
  );

  return (
    <div className={cn('flex flex-col gap-3', fill && 'h-full min-h-0')}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {mode === 'live' &&
          (tail.isTailing ? (
            <span className="text-status-info inline-flex items-center gap-1">
              <Radio className="h-3 w-3 motion-safe:animate-pulse" aria-hidden />
              Following live output
            </span>
          ) : (
            <span className="text-text-muted">{SERIAL_CAPTURE_ENDED}</span>
          ))}
        <span className="text-text-muted">{SERIAL_COLUMNS} columns</span>
        <div role="group" aria-label="Serial view" className="inline-flex gap-1">
          {toggle('live', 'Live')}
          {toggle('lines', 'Lines')}
        </div>
        {mode === 'live' && focus !== undefined && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Link2 className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{focus.label}</span>
            <Button type="button" size="sm" variant="link" onClick={() => setMode('lines')}>
              Show its lines
            </Button>
          </span>
        )}
        {actions !== undefined && <div className="ml-auto">{actions}</div>}
      </div>
      {mode === 'live' ? (
        tail.entries.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {tail.isTailing ? 'Waiting for console output.' : notFoundMessage}
          </p>
        ) : (
          <>
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <SerialTerminal
                entries={tail.entries}
                ariaLabel={SOL_LOG_ARIA_LABEL}
                columns={SERIAL_COLUMNS}
                className={fill ? 'flex-1' : 'h-96'}
              />
            </Suspense>
            {tail.hasMore && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                disabled={tail.isFetchingMore}
                onClick={tail.loadMore}
              >
                Load more
              </Button>
            )}
          </>
        )
      ) : (
        <LogStreamView
          tail={tail}
          ariaLabel={SOL_LOG_ARIA_LABEL}
          emptyMessage={notFoundMessage}
          waitingMessage="Waiting for console output."
          showLevelFilter={false}
          fill={fill}
          focus={focus}
          linkHint={linkHint}
        />
      )}
    </div>
  );
}
