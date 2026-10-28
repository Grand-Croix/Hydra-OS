import { render } from '@testing-library/react';
import { useForm } from 'react-hook-form';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { usePrefixesQuery } = vi.hoisted(() => ({ usePrefixesQuery: vi.fn() }));

vi.mock('~/lib/api', () => ({
  tsr: { listPrefixes: { useQuery: usePrefixesQuery } },
}));

import { PrefixCombobox } from '../fk-comboboxes';

function PrefixField({ zoneId }: { zoneId?: string }) {
  const { control } = useForm<{ prefixId: string }>({ defaultValues: { prefixId: '' } });
  return <PrefixCombobox control={control} name="prefixId" zoneId={zoneId} />;
}

function lastPrefixQuery() {
  return usePrefixesQuery.mock.lastCall?.[0];
}

describe('PrefixCombobox zone filter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    usePrefixesQuery.mockReturnValue({
      data: { status: 200, body: { data: [], meta: { page: 1, pageSize: 50, totalItems: 0, totalPages: 0 } } },
    });
  });

  it('asks the server for zone-less prefixes when zoneId is the literal null', () => {
    render(<PrefixField zoneId="null" />);

    expect(lastPrefixQuery()).toMatchObject({
      queryKey: ['prefixes', 'fk', 'null', ''],
      queryData: { query: { zoneId: 'null', pageSize: 50 } },
    });
  });

  it('scopes the server query to the selected zone', () => {
    render(<PrefixField zoneId="zone-1" />);

    expect(lastPrefixQuery()).toMatchObject({
      queryKey: ['prefixes', 'fk', 'zone-1', ''],
      queryData: { query: { zoneId: 'zone-1' } },
    });
  });

  it('sends no zone filter before a zone is chosen', () => {
    render(<PrefixField />);

    expect(lastPrefixQuery()?.queryData.query.zoneId).toBeUndefined();
  });
});
