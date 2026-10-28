import { Button } from '@repo/ui/components/button';
import { cn } from '@repo/ui/utils';
import { PanelBottomOpen, ScrollText, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';
import { JobLogViewer, NO_JOB_LOG_ACCESS_MESSAGE } from './job-log-viewer';
import type { LogFocus } from './log-stream-view';
import { SerialConsole, type SerialMode, type SerialTail } from './serial-console';

export const SERIAL_CONSOLE_UNAVAILABLE_MESSAGE =
  'Serial console output is unavailable because this job is not tied to a device.';
export const LINK_HINT = 'Select a step to link its lines';

type OutputSource = 'job' | 'serial';

export interface JobOutputPaneProps {
  jobId: string;
  inFlight: boolean;
  fill: boolean;
  logsAllowed: boolean;
  /** Null for a job without a device. */
  serialTail: SerialTail | null;
  /** Held by the caller so docking or undocking keeps the console's Live or Lines view. */
  serialMode: SerialMode;
  onSerialModeChange: (mode: SerialMode) => void;
  focus?: LogFocus;
  docked: boolean;
  onDock: () => void;
}

export function JobOutputPane({
  jobId,
  inFlight,
  fill,
  logsAllowed,
  serialTail,
  serialMode,
  onSerialModeChange,
  focus,
  docked,
  onDock,
}: JobOutputPaneProps) {
  const [source, setSource] = useState<OutputSource>('job');
  const [serialOpened, setSerialOpened] = useState(false);
  const [seenSerial, setSeenSerial] = useState(0);
  const serialCount = serialTail?.entries.length ?? 0;
  const showSerial = !docked && source === 'serial';

  useEffect(() => {
    if (showSerial) setSeenSerial(serialCount);
  }, [showSerial, serialCount]);

  if (!logsAllowed) return <p className="text-muted-foreground text-sm">{NO_JOB_LOG_ACCESS_MESSAGE}</p>;

  const unseen = serialTail !== null && !docked && !showSerial && serialCount > seenSerial;
  const pick = (next: OutputSource) => {
    setSource(next);
    if (next === 'serial') setSerialOpened(true);
  };

  return (
    <div className={cn('flex flex-col gap-3', fill && 'h-full min-h-0')}>
      {docked ? (
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <ScrollText className="h-3.5 w-3.5" aria-hidden />
          Job log
        </p>
      ) : (
        <div role="group" aria-label="Output" className="inline-flex gap-1">
          <Button
            type="button"
            size="sm"
            variant={source === 'job' ? 'secondary' : 'ghost'}
            aria-pressed={source === 'job'}
            onClick={() => pick('job')}
          >
            <ScrollText className="mr-1 h-3.5 w-3.5" aria-hidden />
            Job log
          </Button>
          <Button
            type="button"
            size="sm"
            variant={source === 'serial' ? 'secondary' : 'ghost'}
            aria-pressed={source === 'serial'}
            onClick={() => pick('serial')}
          >
            <Terminal className="mr-1 h-3.5 w-3.5" aria-hidden />
            Serial console
            {unseen && (
              <span
                role="img"
                aria-label="new output"
                className="bg-status-info ml-1.5 inline-block h-1.5 w-1.5 rounded-full"
              />
            )}
          </Button>
        </div>
      )}
      {/* the job log stays mounted while hidden so its cursor and rows survive a switch */}
      <div hidden={showSerial} className={cn(fill && 'min-h-0 flex-1')}>
        <JobLogViewer jobId={jobId} inFlight={inFlight} fill={fill} focus={focus} linkHint={LINK_HINT} />
      </div>
      {serialOpened && !docked && (
        <div hidden={!showSerial} className={cn(fill && 'min-h-0 flex-1')}>
          {serialTail === null ? (
            <p className="text-muted-foreground text-sm">{SERIAL_CONSOLE_UNAVAILABLE_MESSAGE}</p>
          ) : (
            <SerialConsole
              tail={serialTail}
              mode={serialMode}
              onModeChange={onSerialModeChange}
              focus={focus}
              linkHint={LINK_HINT}
              fill={fill}
              actions={
                <Button type="button" variant="ghost" size="sm" className="hidden @4xl:inline-flex" onClick={onDock}>
                  <PanelBottomOpen className="mr-1 h-3.5 w-3.5" aria-hidden />
                  Dock below
                </Button>
              }
            />
          )}
        </div>
      )}
    </div>
  );
}
