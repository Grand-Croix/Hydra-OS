// An out-of-range page returns no rows while the org still has prefixes: the table must stay so its page clamp can run.
import type { PrefixDetail } from '@repo/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { listPrefixes } = vi.hoisted(() => ({ listPrefixes: vi.fn() }));

vi.mock('~/lib/api', () => ({ tsr: { listPrefixes: { useQuery: listPrefixes } } }));
vi.mock('~/components/filter-fields', () => ({
  useVrfFilter: () => undefined,
  useZoneFilter: () => undefined,
  useIpamRoleFilter: () => undefined,
}));
vi.mock('~/components/tag-filter', () => ({ TableTagFilter: () => null, useTagIdParam: () => [] }));
vi.mock('~/components/entity-panel', () => ({ EntityPanel: () => null }));
vi.mock('@repo/domain-ui/hooks/use-server-table', () => ({
  useServerTable: () => ({ query: { page: 999, pageSize: 20 }, search: '', activeFilters: [], panelId: undefined }),
}));
vi.mock('@repo/domain-ui/components/server-data-table', () => ({
  ServerDataTable: ({ meta }: { meta?: { totalItems: number } }) => <div>table of {meta?.totalItems} prefixes</div>,
}));

import { PrefixTable } from '../prefix-table';

function pageResult(rows: PrefixDetail[], totalItems: number) {
  return {
    data: { status: 200, body: { data: rows, meta: { page: 999, pageSize: 20, totalItems, totalPages: 2 } } },
    isPending: false,
    isLoading: false,
    isFetching: false,
  };
}

describe('PrefixTable blank slate', () => {
  it('keeps the table on a page past the end while prefixes exist', () => {
    listPrefixes.mockReturnValue(pageResult([], 22));

    render(<PrefixTable name="prefixes" blankSlate={<p>No prefixes yet</p>} />);

    expect(screen.getByText('table of 22 prefixes')).toBeInTheDocument();
    expect(screen.queryByText('No prefixes yet')).not.toBeInTheDocument();
  });

  it('shows the blank slate when the org has no prefixes', () => {
    listPrefixes.mockReturnValue(pageResult([], 0));

    render(<PrefixTable name="prefixes" blankSlate={<p>No prefixes yet</p>} />);

    expect(screen.getByText('No prefixes yet')).toBeInTheDocument();
    expect(screen.queryByText(/table of/)).not.toBeInTheDocument();
  });
});
