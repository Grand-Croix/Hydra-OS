import {
  DcimInterfaceKindSchema,
  DcimInterfaceLinkTypeSchema,
  DcimInterfaceTypeSchema,
  type DcimInterfaceKind,
  type DcimInterfaceLinkType,
  type DcimInterfaceType,
} from '@repo/api-client';
import { UrlFilter, searchText, type UpdateSearch } from '@repo/domain-ui/components/url-filter';
import { useLocation } from '@tanstack/react-router';
import {
  DeviceRoleFilter,
  DeviceScopeFilters,
  YES_NO_LABELS,
  YesNoFilter,
  usePortFilters,
  yesNo,
  type PortFilters,
  type YesNo,
  type YesNoLabels,
} from '~/components/ports/port-filters';
import { TableTagFilter } from '~/components/tag-filter';
import { tsr } from '~/lib/api';
import { INTERFACE_TYPE_OPTIONS, LINK_TYPE_OPTIONS } from './interface-format';

export interface InterfaceFilters extends Omit<PortFilters, 'type'> {
  type?: DcimInterfaceType;
  deviceModelId?: string;
  fabric?: string;
  switchRole?: string;
  kind?: DcimInterfaceKind;
  linkType?: DcimInterfaceLinkType;
  enabled?: YesNo;
  mgmtOnly?: YesNo;
  hasIp?: YesNo;
}

const SWITCH_ROLES = new Set(['Switch', 'NetworkSwitch']);
const FABRIC_OPTIONS = ['east-west', 'north-south', 'oob'].map((value) => ({ value, label: value }));
const SWITCH_ROLE_OPTIONS = ['leaf', 'spine', 'management', 'console-server'].map((value) => ({ value, label: value }));
const KIND_OPTIONS = DcimInterfaceKindSchema.options.map((value) => ({
  value,
  label: value === 'virtual' ? 'Virtual' : 'Physical',
}));

const YES_NO_FILTERS = ['enabled', 'mgmtOnly', 'cabled', 'connected', 'occupied', 'hasIp'] as const;

const INTERFACE_YES_NO_LABELS: Record<(typeof YES_NO_FILTERS)[number], YesNoLabels> = {
  ...YES_NO_LABELS,
  enabled: { all: 'Enabled: any', yes: 'Enabled', no: 'Disabled' },
  mgmtOnly: { all: 'Mgmt only: any', yes: 'Mgmt only', no: 'Not mgmt only' },
  hasIp: { all: 'Has IP: any', yes: 'Has IP', no: 'No IP' },
};

export function useInterfaceFilters(): InterfaceFilters {
  const search: Record<string, unknown> = useLocation().search;
  return {
    ...usePortFilters(),
    type: DcimInterfaceTypeSchema.safeParse(search.type).data,
    deviceModelId: searchText(search.deviceModelId),
    fabric: searchText(search.fabric),
    switchRole: searchText(search.switchRole),
    kind: DcimInterfaceKindSchema.safeParse(search.kind).data,
    linkType: DcimInterfaceLinkTypeSchema.safeParse(search.linkType).data,
    enabled: yesNo(search.enabled),
    mgmtOnly: yesNo(search.mgmtOnly),
    hasIp: yesNo(search.hasIp),
  };
}

export function InterfaceFilterBar({
  filters,
  updateSearch,
}: {
  filters: InterfaceFilters;
  updateSearch: UpdateSearch;
}) {
  const models = tsr.listDeviceModels.useQuery({ queryKey: ['device-models', 'fk'], queryData: { query: {} } });
  const modelOptions =
    models.data?.status === 200
      ? models.data.body.map((m) => ({ value: m.id, label: `${m.manufacturer} ${m.model}` }))
      : [];
  const isSwitch = filters.deviceRole !== undefined && SWITCH_ROLES.has(filters.deviceRole);

  return (
    <div className="flex flex-wrap gap-2">
      <DeviceScopeFilters filters={filters} updateSearch={updateSearch} />
      <DeviceRoleFilter filters={filters} updateSearch={updateSearch} />
      {isSwitch ? (
        <>
          <UrlFilter
            name="fabric"
            value={filters.fabric}
            allLabel="All fabrics"
            options={FABRIC_OPTIONS}
            updateSearch={updateSearch}
          />
          <UrlFilter
            name="switchRole"
            value={filters.switchRole}
            allLabel="All switch roles"
            options={SWITCH_ROLE_OPTIONS}
            updateSearch={updateSearch}
          />
        </>
      ) : null}
      <UrlFilter
        name="deviceModelId"
        value={filters.deviceModelId}
        allLabel="All device models"
        options={modelOptions}
        updateSearch={updateSearch}
      />
      <TableTagFilter objectType="INTERFACE" updateSearch={updateSearch} />
      <UrlFilter
        name="kind"
        value={filters.kind}
        allLabel="All kinds"
        options={KIND_OPTIONS}
        updateSearch={updateSearch}
      />
      <UrlFilter
        name="type"
        value={filters.type}
        allLabel="All types"
        options={INTERFACE_TYPE_OPTIONS}
        updateSearch={updateSearch}
      />
      <UrlFilter
        name="linkType"
        value={filters.linkType}
        allLabel="All link types"
        options={LINK_TYPE_OPTIONS}
        updateSearch={updateSearch}
      />
      {YES_NO_FILTERS.map((name) => (
        <YesNoFilter
          key={name}
          name={name}
          value={filters[name]}
          labels={INTERFACE_YES_NO_LABELS[name]}
          updateSearch={updateSearch}
        />
      ))}
    </div>
  );
}
