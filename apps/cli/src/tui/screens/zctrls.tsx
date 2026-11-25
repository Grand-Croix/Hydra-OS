import React from 'react';
import type { CliApiClient } from '../../core/client.js';
import { interfaceColumns, zctrlDetailFields, zctrlListColumns } from '../../core/dcim/columns.js';
import { getZctrl, listZctrls, type ZoneControllerListItem } from '../../core/dcim/zctrls.js';
import { DetailView } from '../components/detail-view.js';
import { ErrorView } from '../components/error-view.js';
import { Loading } from '../components/loading.js';
import { NavTable } from '../components/nav-table.js';
import { StaticTable } from '../components/static-table.js';
import { useAsync, usePaginatedAsync } from '../hooks.js';
import { useRouter } from '../router.js';

export function ZctrlsListScreen({ client }: { client: CliApiClient }) {
  const { push, pop } = useRouter();
  const { result, loading, error, nextPage, prevPage, pageInfo } = usePaginatedAsync((query) =>
    listZctrls(client, query),
  );

  if (loading) return <Loading message="Fetching zone controllers..." />;
  if (error) return <ErrorView message={error} onBack={pop} />;

  return (
    <NavTable<ZoneControllerListItem>
      columns={zctrlListColumns}
      rows={result?.data ?? []}
      onSelect={(row) => push({ screen: 'zctrl-detail', params: { id: String(row.id) }, title: row.name })}
      onBack={pop}
      pageInfo={pageInfo}
      onNextPage={nextPage}
      onPrevPage={prevPage}
    />
  );
}

export function ZctrlDetailScreen({ client, id }: { client: CliApiClient; id: string }) {
  const { pop } = useRouter();
  const { data, loading, error } = useAsync(() => getZctrl(client, id), [id]);

  if (loading) return <Loading message="Loading zone controller..." />;
  if (error) return <ErrorView message={error} onBack={pop} />;
  if (!data) return <ErrorView message="Zone controller not found" onBack={pop} />;

  return (
    <DetailView title={data.name} subtitle={`#${data.id}`} fields={zctrlDetailFields(data)} onBack={pop}>
      <StaticTable title="Interfaces" columns={interfaceColumns} rows={data.interfaces} />
    </DetailView>
  );
}
