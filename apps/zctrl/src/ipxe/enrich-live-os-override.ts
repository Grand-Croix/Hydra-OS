import { enrichLiveOsOverrideSchema } from '../common/redis/boot-markers.schema';
import { enrichLiveOs } from '../common/redis/redis-keys';
import type { RedisService } from '../common/redis/redis.service';
import type { PlanReader } from '../saga-framework/plan-manager-holder';
import { TERMINAL_STATUSES } from '../saga-framework/state.types';

import type { LiveOsOverrideLookup } from './chain.service';

// unlike readJson, a malformed value rejects so the chain warns; a failed read or plan lookup rejects the same way
export function enrichLiveOsOverrideLookup(
  cache: Pick<RedisService, 'get'>,
  plans: () => PlanReader | null,
): LiveOsOverrideLookup {
  return async (normalizedMac, jobId) => {
    const raw = await cache.get(enrichLiveOs(normalizedMac), jobId);
    if (raw === null) return null;
    const override = enrichLiveOsOverrideSchema.parse(JSON.parse(raw));
    const plan = (await plans()?.getPlan(override.planId)) ?? null;
    return plan !== null && !TERMINAL_STATUSES.has(plan.status) ? override.liveOs : null;
  };
}
