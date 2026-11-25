import { SECONDARY_FILTER_IDS, type SecondaryFilterId } from './model';

export const STAGE_IDS = ['scanned', 'waiting', 'enriched', 'attention', 'commissioning', 'done'] as const;
export type StageId = (typeof STAGE_IDS)[number];

export const STAGE_LABELS: Record<StageId, string> = {
  scanned: 'Scanned',
  waiting: 'Waiting',
  enriched: 'Enriched',
  attention: 'Needs attention',
  commissioning: 'Commissioning',
  done: 'Done',
};

export interface CommissionSearch {
  stage?: StageId;
  /** Comma-joined secondary filter ids, kept as one string so the url reads `?filter=awaiting,reachable`. */
  filter?: string;
  attempt?: string;
}

function isStageId(value: unknown): value is StageId {
  return typeof value === 'string' && STAGE_IDS.some((id) => id === value);
}
function isFilterId(value: string): value is SecondaryFilterId {
  return SECONDARY_FILTER_IDS.some((id) => id === value);
}

export function parseFilterList(filter: string | undefined): SecondaryFilterId[] {
  if (filter === undefined) return [];
  return [...new Set(filter.split(',').filter(isFilterId))];
}
export function serializeFilterList(ids: readonly SecondaryFilterId[]): string | undefined {
  return ids.length === 0 ? undefined : ids.join(',');
}

export function parseCommissionSearch(search: Record<string, unknown>): CommissionSearch {
  const filter = typeof search.filter === 'string' ? serializeFilterList(parseFilterList(search.filter)) : undefined;
  return {
    stage: isStageId(search.stage) ? search.stage : undefined,
    filter,
    attempt: typeof search.attempt === 'string' && search.attempt !== '' ? search.attempt : undefined,
  };
}
