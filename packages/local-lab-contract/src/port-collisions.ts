export type PortListener = { key: string; label: string; port: number };

/** For each proposed listener, the other listener on its port. Proposed rows are checked against each
 *  other on their final values, so two keys that trade ports in one save pass. */
export function portCollisions(
  proposed: readonly PortListener[],
  fixed: readonly PortListener[],
): Record<string, PortListener> {
  const byPort = new Map<number, PortListener[]>();
  for (const listener of [...fixed, ...proposed]) {
    byPort.set(listener.port, [...(byPort.get(listener.port) ?? []), listener]);
  }
  const clashes: Record<string, PortListener> = {};
  for (const listener of proposed) {
    const holder = byPort.get(listener.port)?.find((other) => other.key !== listener.key);
    if (holder) clashes[listener.key] = holder;
  }
  return clashes;
}
