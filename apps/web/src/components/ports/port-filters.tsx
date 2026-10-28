import { DeviceRoleSchema, type TagObjectTypeValue } from '@repo/api-client';
import { DEVICE_ROLE_OPTIONS } from '@repo/domain-ui/components/rack-views';
import { UrlFilter, searchText, type UpdateSearch } from '@repo/domain-ui/components/url-filter';
import { keepPreviousData } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { useState } from 'react';
import type { z } from 'zod';
import { useDeviceOptions, useZoneOptions } from '~/components/fk-comboboxes';
import { TableTagFilter, useTagIdParam } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import type { ExtraPortFilter } from './port-kinds';

const CABLE_STATE_FILTERS = ['cabled', 'connected', 'occupied'] as const;
export type YesNo = 'true' | 'false';

export interface PortFilters {
  deviceId?: string;
  zoneId?: string;
  rackId?: string;
  deviceRole?: z.infer<typeof DeviceRoleSchema>;
  type?: string;
  cabled?: YesNo;
  connected?: YesNo;
  occupied?: YesNo;
  tagId?: string[];
  feedSide?: string;
  feedLegPhase?: string;
  rearPortId?: string;
}

export const yesNo = (value: unknown): YesNo | undefined =>
  value === true || value === 'true' ? 'true' : value === false || value === 'false' ? 'false' : undefined;

/** Filters live in the URL so a filtered list is shareable; the hook reads them back for the query. */
export function usePortFilters(): PortFilters {
  const search: Record<string, unknown> = useLocation().search;
  const tagId = useTagIdParam();
  return {
    deviceId: searchText(search.deviceId),
    zoneId: searchText(search.zoneId),
    rackId: searchText(search.rackId),
    deviceRole: DeviceRoleSchema.safeParse(search.deviceRole).data,
    type: searchText(search.type),
    cabled: yesNo(search.cabled),
    connected: yesNo(search.connected),
    occupied: yesNo(search.occupied),
    tagId: tagId.length ? tagId : undefined,
    feedSide: searchText(search.feedSide),
    feedLegPhase: searchText(search.feedLegPhase),
    rearPortId: searchText(search.rearPortId),
  };
}

export const YES_NO_LABELS = {
  cabled: { all: 'Cabled: any', yes: 'Cabled', no: 'Not cabled' },
  connected: { all: 'Connected: any', yes: 'Connected', no: 'Not connected' },
  occupied: { all: 'Occupied: any', yes: 'Occupied', no: 'Free' },
} satisfies Record<(typeof CABLE_STATE_FILTERS)[number], YesNoLabels>;

export interface YesNoLabels {
  all: string;
  yes: string;
  no: string;
}

interface YesNoFilterProps {
  name: string;
  value: YesNo | undefined;
  labels: YesNoLabels;
  updateSearch: UpdateSearch;
}

export function YesNoFilter({ name, value, labels, updateSearch }: YesNoFilterProps) {
  return (
    <UrlFilter
      name={name}
      value={value}
      allLabel={labels.all}
      options={[
        { value: 'true', label: labels.yes },
        { value: 'false', label: labels.no },
      ]}
      updateSearch={updateSearch}
    />
  );
}

interface DeviceScopeFiltersProps {
  filters: Pick<PortFilters, 'zoneId' | 'rackId' | 'deviceId'>;
  updateSearch: UpdateSearch;
}

export function DeviceScopeFilters({ filters, updateSearch }: DeviceScopeFiltersProps) {
  const [deviceSearch, setDeviceSearch] = useState('');
  const [zoneSearch, setZoneSearch] = useState('');
  const [rackSearch, setRackSearch] = useState('');
  const deviceOptions = useDeviceOptions(deviceSearch);
  const zoneOptions = useZoneOptions(zoneSearch);
  const racks = tsr.listDcimRacks.useQuery({
    queryKey: ['dcim-racks', 'fk', filters.zoneId, rackSearch],
    queryData: { query: { zoneId: filters.zoneId, search: rackSearch || undefined, pageSize: 100 } },
    placeholderData: keepPreviousData,
  });
  const selectedRack = tsr.getDcimRack.useQuery({
    queryKey: ['dcim-racks', 'item', filters.rackId],
    queryData: { params: { id: filters.rackId ?? '' } },
    enabled: Boolean(filters.rackId),
  });
  const rackRows = racks.data?.status === 200 ? racks.data.body.data : [];
  const pinnedRack = selectedRack.data?.status === 200 ? selectedRack.data.body : undefined;
  // A deep-linked rack outside the first page of options would otherwise show as "All racks".
  const rackOptions = [
    ...(pinnedRack && !rackRows.some((r) => r.id === pinnedRack.id) ? [pinnedRack] : []),
    ...rackRows,
  ].map((r) => ({ value: r.id, label: r.name }));

  return (
    <>
      <UrlFilter
        name="zoneId"
        value={filters.zoneId}
        allLabel="All zones"
        options={zoneOptions}
        updateSearch={updateSearch}
        onSearchChange={setZoneSearch}
      />
      <UrlFilter
        name="rackId"
        value={filters.rackId}
        allLabel="All racks"
        options={rackOptions}
        updateSearch={updateSearch}
        onSearchChange={setRackSearch}
      />
      <UrlFilter
        name="deviceId"
        value={filters.deviceId}
        allLabel="All devices"
        options={deviceOptions}
        updateSearch={updateSearch}
        onSearchChange={setDeviceSearch}
      />
    </>
  );
}

interface PortFilterBarProps {
  filters: PortFilters;
  updateSearch: UpdateSearch;
  tagObjectType: TagObjectTypeValue;
  typeOptions: { value: string; label: string }[];
  extraFilters?: ExtraPortFilter[];
}

/** NetBox's port filter order: zone, rack, device, role, type, cable state, tags. */
export function DeviceRoleFilter({
  filters,
  updateSearch,
}: {
  filters: Pick<PortFilters, 'deviceRole'>;
  updateSearch: UpdateSearch;
}) {
  return (
    <UrlFilter
      name="deviceRole"
      value={filters.deviceRole}
      allLabel="All device roles"
      options={DEVICE_ROLE_OPTIONS}
      updateSearch={updateSearch}
    />
  );
}

export function PortFilterBar({
  filters,
  updateSearch,
  tagObjectType,
  typeOptions,
  extraFilters = [],
}: PortFilterBarProps) {
  return (
    <div className="flex flex-wrap gap-2">
      <DeviceScopeFilters filters={filters} updateSearch={updateSearch} />
      <DeviceRoleFilter filters={filters} updateSearch={updateSearch} />
      <UrlFilter
        name="type"
        value={filters.type}
        allLabel="All types"
        options={typeOptions}
        updateSearch={updateSearch}
      />
      {extraFilters.map((filter) => (
        <UrlFilter key={filter.name} value={filters[filter.name]} updateSearch={updateSearch} {...filter} />
      ))}
      {CABLE_STATE_FILTERS.map((name) => (
        <YesNoFilter
          key={name}
          name={name}
          value={filters[name]}
          labels={YES_NO_LABELS[name]}
          updateSearch={updateSearch}
        />
      ))}
      <TableTagFilter objectType={tagObjectType} updateSearch={updateSearch} />
    </div>
  );
}
