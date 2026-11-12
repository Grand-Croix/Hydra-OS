import type { Redis } from 'ioredis';
import { REDIS_KEYS } from 'src/common/redis/redis-keys';
import { z } from 'zod';

import { toStackPhase } from './stack.phase';

// The leader publishes each stack's mapped graph every tick so any replica can
// serve detail reads; the TTL lets snapshots age out if the leader stops.
export const STACK_GRAPH_TTL_MS = 30_000;

const GraphSnapshotSchema = z.record(z.unknown());

export function toGraphBody(graph: { uid: string; phase: string }): Record<string, unknown> {
  return { ...graph, id: graph.uid, phase: toStackPhase(graph.phase) };
}

export async function writeGraphSnapshot(
  redis: Redis,
  organizationId: string,
  uid: string,
  body: Record<string, unknown>,
  ttlMs: number = STACK_GRAPH_TTL_MS,
): Promise<void> {
  await redis.set(REDIS_KEYS.stackGraph(organizationId, uid), JSON.stringify(body), 'PX', ttlMs);
}

export async function readGraphSnapshot(
  redis: Redis,
  organizationId: string,
  uid: string,
): Promise<Record<string, unknown> | null> {
  const raw = await redis.get(REDIS_KEYS.stackGraph(organizationId, uid));
  if (!raw) return null;
  try {
    const parsed = GraphSnapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function dropGraphSnapshot(redis: Redis, organizationId: string, uid: string): Promise<void> {
  await redis.del(REDIS_KEYS.stackGraph(organizationId, uid));
}
