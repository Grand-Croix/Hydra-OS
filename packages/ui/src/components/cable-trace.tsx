import { ArrowLeftRight, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';

import { Badge } from './badge';

export interface CableTraceEndView {
  device: React.ReactNode;
  port: React.ReactNode;
}

export interface CableTraceSegmentView {
  key: string;
  near: CableTraceEndView;
  cable: React.ReactNode;
  far: CableTraceEndView | null;
}

/** A pass-through between two cables: a patch panel's front and rear port, or a circuit's two sides. */
export interface CableTraceHopView {
  from: React.ReactNode;
  to: React.ReactNode;
  detail: React.ReactNode;
}

export interface CableTraceSummaryProps {
  complete: boolean;
  segmentCount: number;
  /** Total length label, e.g. `1 m / 3.28 ft`; null renders the em dash. */
  length: string | null;
}

export function CableTraceSummary({ complete, segmentCount, length }: CableTraceSummaryProps) {
  return (
    <>
      <Badge variant={complete ? 'success' : 'warning'} size="sm">
        {complete ? 'Trace completed' : 'Incomplete'}
      </Badge>
      <span>
        Segments <span className="text-foreground">{segmentCount}</span>
      </span>
      <span>
        Total length <span className="text-foreground">{length ?? '—'}</span>
      </span>
    </>
  );
}

function End({ end, mirrored }: { end: CableTraceEndView; mirrored?: boolean }) {
  const Chevron = mirrored ? ChevronLeft : ChevronRight;
  const [first, second] = mirrored ? [end.port, end.device] : [end.device, end.port];
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1">
      <span className="flex min-w-0">{first}</span>
      <Chevron className="text-text-muted size-3 shrink-0" />
      <span className="flex min-w-0">{second}</span>
    </span>
  );
}

const Wire = () => <span aria-hidden className="bg-border-dim hidden h-px w-4 shrink-0 sm:block" />;

export interface CableTracePathProps {
  segments: CableTraceSegmentView[];
  hops: CableTraceHopView[];
}

/** Vertical path, one row per cable: device › port — cable — port ‹ device, with pass-through hops in between. */
export function CableTracePath({ segments, hops }: CableTracePathProps) {
  if (segments.length === 0) return <p className="text-muted-foreground text-sm">This port has no cable.</p>;
  return (
    <ol className="space-y-3">
      {segments.map((segment, index) => {
        const hop = hops[index];
        return (
          <React.Fragment key={segment.key}>
            <li className="flex flex-wrap items-center gap-2 text-sm">
              <End end={segment.near} />
              <Wire />
              <span className="inline-flex flex-wrap items-center gap-2">{segment.cable}</span>
              <Wire />
              {segment.far ? (
                <End end={segment.far} mirrored />
              ) : (
                <span className="text-text-muted text-xs">Not terminated</span>
              )}
            </li>
            {hop ? (
              <li className="text-muted-foreground flex flex-wrap items-center gap-2 pl-4 text-xs">
                {hop.from}
                <ArrowLeftRight className="size-3 shrink-0" aria-label="passes through" />
                {hop.to}
                <span>{hop.detail}</span>
              </li>
            ) : null}
          </React.Fragment>
        );
      })}
    </ol>
  );
}
