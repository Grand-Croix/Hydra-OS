import { cn } from '@repo/ui/utils';
import { formatDuration } from '@repo/utils';
import { useEffect, useMemo, useState } from 'react';

type ClockListener = (now: number) => void;

const listeners = new Set<ClockListener>();
let timer: ReturnType<typeof setTimeout> | null = null;
let lastTick = 0;

// one timer for every reader, fired on the wall-clock second, so all live times on a page change in one render
function tick() {
  lastTick = Date.now();
  for (const listener of listeners) listener(lastTick);
  timer = setTimeout(tick, 1000 - (lastTick % 1000));
}

function subscribe(listener: ClockListener): () => void {
  listeners.add(listener);
  if (timer === null) {
    lastTick = Date.now();
    timer = setTimeout(tick, 1000 - (lastTick % 1000));
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0 || timer === null) return;
    clearTimeout(timer);
    timer = null;
  };
}

export function useNow(active: boolean): number {
  // a reader that mounts mid-second starts on the shared tick, so it never shows a later time than its neighbors
  const [now, setNow] = useState(() => (timer === null ? Date.now() : lastTick));
  useEffect(() => {
    if (!active) return;
    const unsubscribe = subscribe(setNow);
    setNow(lastTick);
    return unsubscribe;
  }, [active]);
  return now;
}

// a time that changes every second counts whole seconds, so no frozen tenth sits beside the ticking digit
export function formatLiveMs(ms: number): string {
  return formatDuration(Math.floor(Math.max(0, ms) / 1000));
}

/** The time left until a zone-controller-published deadline, as a `<time>` whose dateTime is the deadline itself. */
export function DeadlineCountdown({ deadlineAtMs, className }: { deadlineAtMs: number; className?: string }) {
  const iso = useMemo(() => new Date(deadlineAtMs).toISOString(), [deadlineAtMs]);
  const now = useNow(true);
  return (
    <time dateTime={iso} className={cn('tabular-nums', className)}>
      {formatLiveMs(deadlineAtMs - now)} left
    </time>
  );
}
