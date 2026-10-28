import { BgpSessionStatusSchema, type BgpSessionListQuery } from '@repo/api-client';
import { BGP_SESSION_STATUS_OPTIONS } from '@repo/domain-ui/components/bgp-badges';
import { UrlFilter, searchText, type UpdateSearch } from '@repo/domain-ui/components/url-filter';
import { asnLabel } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { useDeferredValue, useState } from 'react';
import { tsr } from '~/lib/api';

export type SessionFilters = Pick<BgpSessionListQuery, 'deviceId' | 'zoneId' | 'asnId' | 'peerGroupId' | 'status'>;

/** Filters live in the URL so the list is shareable; the hook reads them back for the query. */
export function useSessionFilters(): SessionFilters {
  const search: Record<string, unknown> = useLocation().search;
  return {
    deviceId: searchText(search.deviceId),
    zoneId: searchText(search.zoneId),
    asnId: searchText(search.asnId),
    peerGroupId: searchText(search.peerGroupId),
    status: BgpSessionStatusSchema.safeParse(search.status).data,
  };
}

export function SessionFilterBar({ filters, updateSearch }: { filters: SessionFilters; updateSearch: UpdateSearch }) {
  const [deviceSearch, setDeviceSearch] = useState('');
  const [asnSearch, setAsnSearch] = useState('');
  const deferredAsnSearch = useDeferredValue(asnSearch);

  const devices = tsr.getServers.useQuery({
    queryKey: ['servers-active', 'fk', deviceSearch],
    queryData: { query: { search: deviceSearch || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  const zones = tsr.getZones.useQuery({ queryKey: ['zones', 'fk'], queryData: { query: { pageSize: 100 } } });
  const asns = tsr.listAsns.useQuery({
    queryKey: ['asns', 'fk', deferredAsnSearch],
    queryData: { query: { search: deferredAsnSearch || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  const peerGroups = tsr.listBgpPeerGroups.useQuery({
    queryKey: ['bgp-peer-groups', 'fk'],
    queryData: { query: { pageSize: 100 } },
  });

  const deviceOptions =
    devices.data?.status === 200 ? devices.data.body.data.map((d) => ({ value: d.id, label: d.name ?? d.id })) : [];
  const zoneOptions =
    zones.data?.status === 200 ? zones.data.body.data.map((z) => ({ value: z.id, label: z.name })) : [];
  const asnOptions =
    asns.data?.status === 200 ? asns.data.body.data.map((a) => ({ value: a.id, label: asnLabel(a.asn) })) : [];
  const peerGroupOptions =
    peerGroups.data?.status === 200 ? peerGroups.data.body.data.map((g) => ({ value: g.id, label: g.name })) : [];

  return (
    <div className="flex flex-wrap gap-2">
      <UrlFilter
        name="deviceId"
        value={filters.deviceId}
        allLabel="All devices"
        options={deviceOptions}
        updateSearch={updateSearch}
        onSearchChange={setDeviceSearch}
      />
      <UrlFilter
        name="zoneId"
        value={filters.zoneId}
        allLabel="All zones"
        options={zoneOptions}
        updateSearch={updateSearch}
      />
      <UrlFilter
        name="asnId"
        value={filters.asnId}
        allLabel="All ASNs"
        options={asnOptions}
        updateSearch={updateSearch}
        onSearchChange={setAsnSearch}
      />
      <UrlFilter
        name="peerGroupId"
        value={filters.peerGroupId}
        allLabel="All peer groups"
        options={peerGroupOptions}
        updateSearch={updateSearch}
      />
      <UrlFilter
        name="status"
        value={filters.status}
        allLabel="All statuses"
        options={BGP_SESSION_STATUS_OPTIONS}
        updateSearch={updateSearch}
      />
    </div>
  );
}
