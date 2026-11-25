import type { AppSearchContribution, AppSearchResult } from '@hydrahost/plugin-sdk';
import { safeInternalPath } from '@repo/ui/lib/nav';
import { isRecord } from '@repo/utils';
import { useQueries } from '@tanstack/react-query';
import { useDeferredValue } from 'react';
import { z } from 'zod';

import { usePluginRegistry } from './plugin-registry-provider';

export interface PluginSearchGroup {
  group: string;
  results: readonly (AppSearchResult & { pluginId: string })[];
}

const MIN_QUERY_LENGTH = 2;

const AppSearchResultSchema = z.object({
  label: z.string().min(1),
  group: z.string().min(1),
  to: z.string().refine((to) => safeInternalPath(to) !== undefined),
  description: z.string().optional(),
});

function isAppSearchContribution(contribution: unknown): contribution is AppSearchContribution {
  return isRecord(contribution) && typeof contribution.load === 'function';
}

// a result that fails the schema is dropped alone, so one bad row does not hide the rest of the provider's rows
function parseResults(rows: unknown): AppSearchResult[] {
  if (!Array.isArray(rows)) throw new Error('search provider returned no list');
  return rows.flatMap((row) => {
    const parsed = AppSearchResultSchema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

export function usePluginSearch(query: string): {
  groups: readonly PluginSearchGroup[];
  failedPluginIds: readonly string[];
  isFetching: boolean;
} {
  const registry = usePluginRegistry();
  const deferredQuery = useDeferredValue(query);
  const providers = (registry.slots.get('app-search') ?? []).flatMap(({ pluginId, contribution }) =>
    isAppSearchContribution(contribution) ? [{ pluginId, contribution }] : [],
  );

  const queries = useQueries({
    queries: providers.map(({ pluginId, contribution }, index) => ({
      queryKey: ['plugin-search', pluginId, index, deferredQuery],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        try {
          return parseResults(await contribution.load(deferredQuery, { signal }));
        } catch (error) {
          if (!signal.aborted) console.error(`[plugin-host] search provider of plugin "${pluginId}" failed:`, error);
          throw error;
        }
      },
      enabled: deferredQuery.length >= MIN_QUERY_LENGTH,
      retry: false,
      staleTime: 30_000,
    })),
  });

  const byGroup = new Map<string, PluginSearchGroup['results'][number][]>();
  const failedPluginIds = new Set<string>();
  queries.forEach((result, index) => {
    const { pluginId } = providers[index];
    if (result.isError) failedPluginIds.add(pluginId);
    for (const row of result.data ?? []) {
      byGroup.set(row.group, [...(byGroup.get(row.group) ?? []), { ...row, pluginId }]);
    }
  });

  const searchable = query.length >= MIN_QUERY_LENGTH;
  return {
    groups: [...byGroup].map(([group, results]) => ({ group, results })),
    failedPluginIds: [...failedPluginIds],
    // the deferred value trails the query by one render, in which no provider is enabled yet
    isFetching: (searchable && deferredQuery !== query) || queries.some((result) => result.isFetching),
  };
}
