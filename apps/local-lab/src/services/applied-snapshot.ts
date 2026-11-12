import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  APPLY_ACTION,
  APPLY_BLOCKED_BY,
  applyClassFor,
  ApplyClassSchema,
  type ApplyClass,
} from '@repo/local-lab-contract';
import { z } from 'zod';

/** One entry per override the overlay holds, keyed by canonical path. */
export type OverlayEntries = Record<string, string>;

const AppliedClassSchema = z.object({
  digest: z.string(),
  at: z.string(),
  runId: z.string(),
  /** Per-path digests, so a path an apply read and a later save removed can still be named. */
  paths: z.record(z.string(), z.string()),
});

const AppliedSnapshotSchema = z.object({
  schemaVersion: z.literal(1),
  byClass: z.record(ApplyClassSchema, AppliedClassSchema),
});
export type AppliedSnapshot = z.infer<typeof AppliedSnapshotSchema>;

/** The engine's fleet-applied.json already records what the fleet apply reached. */
const ENGINE_OWNED: ReadonlySet<ApplyClass> = new Set<ApplyClass>(['fleet-op']);

// a class with no action (inert, auto) never waits on an apply, so it is never pending
const TRACKED: readonly ApplyClass[] = ApplyClassSchema.options.filter(
  (cls) => APPLY_ACTION[cls] !== null && !ENGINE_OWNED.has(cls),
);

// each tears down the running stack's data or slot, so a lost record must never arm one by itself
const DESTRUCTIVE: readonly ApplyClass[] = ['reslot', 'datastore-reset'];
const ADOPTED_RUN = 'adopted';

const sha256 = (text: string): string => `sha256:${createHash('sha256').update(text).digest('hex')}`;

// the applied.py fleet_digest shape: sorted keys, no whitespace
const canonical = (o: Record<string, string>): string =>
  JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))));

function pathDigests(cls: ApplyClass, overlay: OverlayEntries): Record<string, string> {
  return Object.fromEntries(
    Object.entries(overlay)
      .filter(([path]) => applyClassFor(path) === cls)
      .map(([path, value]) => [path, sha256(value)]),
  );
}

export const digestFor = (cls: ApplyClass, overlay: OverlayEntries): string =>
  sha256(canonical(pathDigests(cls, overlay)));

const EMPTY_DIGEST = sha256(canonical({}));

// $DEVENV_STATE survives the stack wipes (they rm named subpaths only), like the restart marker
export function snapshotPath(): string | null {
  const state = process.env.DEVENV_STATE;
  return state ? join(state, 'lab', 'stack-applied.json') : null;
}

/** Null for a missing, unreadable or foreign-shaped file. */
export function readSnapshot(): AppliedSnapshot | null {
  const path = snapshotPath();
  if (!path) return null;
  try {
    const parsed = AppliedSnapshotSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function withRecords(
  base: AppliedSnapshot | null,
  classes: readonly ApplyClass[],
  overlay: OverlayEntries,
  runId: string,
): AppliedSnapshot {
  const byClass = { ...base?.byClass };
  const at = new Date().toISOString();
  for (const cls of TRACKED.filter((c) => classes.includes(c))) {
    const paths = pathDigests(cls, overlay);
    byClass[cls] = { digest: sha256(canonical(paths)), at, runId, paths };
  }
  return { schemaVersion: 1, byClass };
}

function persist(snapshot: AppliedSnapshot): void {
  const path = snapshotPath();
  if (!path) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(snapshot));
  renameSync(tmp, path);
}

/** What a missing or corrupt file stands for: the destructive classes applied as `overlay` holds them,
 *  every other class unrecorded, so only the non-destructive overrides read as pending. */
const adoption = (overlay: OverlayEntries): AppliedSnapshot => withRecords(null, DESTRUCTIVE, overlay, ADOPTED_RUN);

/** The snapshot on disk, or the adoption written in place of a missing or corrupt one. A failed write
 *  still returns the adoption, so no read ever arms a destructive class. */
export function readOrAdoptSnapshot(overlay: OverlayEntries, onWriteError: (error: unknown) => void): AppliedSnapshot {
  const read = readSnapshot();
  if (read) return read;
  const adopted = adoption(overlay);
  try {
    persist(adopted);
  } catch (error) {
    onWriteError(error);
  }
  return adopted;
}

export function writeSnapshot(classes: readonly ApplyClass[], overlay: OverlayEntries, runId: string): void {
  persist(withRecords(readSnapshot() ?? adoption(overlay), classes, overlay, runId));
}

/** A class with no record compares against "no override", so a missing file leaves exactly the
 *  classes holding an override pending. A class blocked by another pending one waits behind it. */
export function pendingClasses(overlay: OverlayEntries, snapshot: AppliedSnapshot | null): ApplyClass[] {
  const drifted = TRACKED.filter((cls) => digestFor(cls, overlay) !== (snapshot?.byClass[cls]?.digest ?? EMPTY_DIGEST));
  return drifted.filter((cls) => !(APPLY_BLOCKED_BY[cls] ?? []).some((blocker) => drifted.includes(blocker)));
}

/** The paths a pending class differs on: set, moved, or removed since its last apply. */
export function pendingPaths(overlay: OverlayEntries, snapshot: AppliedSnapshot | null): string[] {
  return pendingClasses(overlay, snapshot)
    .flatMap((cls) => {
      const now = pathDigests(cls, overlay);
      const then = snapshot?.byClass[cls]?.paths ?? {};
      return [...new Set([...Object.keys(now), ...Object.keys(then)])].filter((path) => now[path] !== then[path]);
    })
    .sort();
}
