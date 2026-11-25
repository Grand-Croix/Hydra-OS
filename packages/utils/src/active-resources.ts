interface ResourceInfoProcess {
  getActiveResourcesInfo?: () => string[];
}

// Empty outside Node: this module ships in the browser-shared barrel, so it reaches process via globalThis.
export function activeResourceTypes(): string[] {
  const proc = (globalThis as { process?: ResourceInfoProcess }).process;
  return typeof proc?.getActiveResourcesInfo === 'function' ? proc.getActiveResourcesInfo() : [];
}

// Resource type names only (e.g. "resources[3]: PipeWrap=2 TCPSocketWrap=1"); never handle contents.
export function summarizeActiveResources(resources: readonly string[] = activeResourceTypes()): string {
  const counts = new Map<string, number>();
  for (const kind of resources) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const census = [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([kind, count]) => `${kind}=${count}`)
    .join(' ');
  return `resources[${resources.length}]: ${census === '' ? 'none' : census}`;
}

export interface ShutdownWatchdogOptions {
  deadlineMs: number;
  onDeadline: () => void;
  exit: (code: number) => void;
}

// Unref'd, so a drained loop exits before it fires. Exits 0: under an on-failure supervisor a
// non-zero forced exit would turn a leaked handle into a restart loop.
export function armShutdownWatchdog({ deadlineMs, onDeadline, exit }: ShutdownWatchdogOptions): void {
  const timer: unknown = setTimeout(() => {
    onDeadline();
    exit(0);
  }, deadlineMs);
  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
}
