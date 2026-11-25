import { deviceModelLabel } from '@repo/domain-ui/components/device-views';
import { FormCombobox } from '@repo/ui/form/form-combobox';
import { asnLabel } from '@repo/utils';
import { keepPreviousData } from '@tanstack/react-query';
import { useDeferredValue, useState } from 'react';
import type { Control, FieldValues, Path } from 'react-hook-form';
import { tsr } from '~/lib/api';

interface FkProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label?: string;
}

interface ComboboxOption {
  value: string;
  label: string;
}

/** Combobox seed from a `{ id, name }` summary, so edit forms show the current name before the search loads. */
export function seedOption(summary: { id: string; name: string } | null | undefined): ComboboxOption | undefined {
  return summary ? { value: summary.id, label: summary.name } : undefined;
}

interface SeedableFkProps<T extends FieldValues> extends FkProps<T> {
  seedOption?: ComboboxOption;
  noneLabel?: string;
  description?: string;
}

interface SearchFkProps<T extends FieldValues> extends SeedableFkProps<T> {
  label: string;
  placeholder: string;
  emptyMessage: string;
  disabled?: boolean;
  useOptions: (search: string) => ComboboxOption[];
}

export function SearchFkCombobox<T extends FieldValues>({
  control,
  name,
  label,
  seedOption,
  placeholder,
  emptyMessage,
  description,
  disabled,
  noneLabel,
  useOptions,
}: SearchFkProps<T>) {
  const [search, setSearch] = useState('');
  const options = useOptions(useDeferredValue(search));
  const seeded = seedOption && !options.find((o) => o.value === seedOption.value) ? [seedOption, ...options] : options;
  const mergedOptions = noneLabel ? [{ value: '', label: noneLabel }, ...seeded.filter((o) => o.value !== '')] : seeded;
  return (
    <FormCombobox
      control={control}
      name={name}
      label={label}
      options={mergedOptions}
      placeholder={placeholder}
      disabled={disabled}
      searchValue={search}
      onSearchChange={setSearch}
      emptyMessage={emptyMessage}
      description={description}
    />
  );
}

function useProviderOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listProviders.useQuery({
    queryKey: ['providers', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((p) => ({ value: p.id, label: p.name })) : [];
}

export function ProviderCombobox<T extends FieldValues>({ label = 'Provider', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search providers…"
      emptyMessage="No providers found"
      useOptions={useProviderOptions}
    />
  );
}

function useCircuitTypeOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listCircuitTypes.useQuery({
    queryKey: ['circuit-types', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((t) => ({ value: t.id, label: t.name })) : [];
}

export function CircuitTypeCombobox<T extends FieldValues>({ label = 'Circuit type', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search circuit types…"
      emptyMessage="No circuit types found"
      useOptions={useCircuitTypeOptions}
    />
  );
}

function useProviderNetworkOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listProviderNetworks.useQuery({
    queryKey: ['provider-networks', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((n) => ({ value: n.id, label: n.name })) : [];
}

export function ProviderNetworkCombobox<T extends FieldValues>({
  label = 'Provider network',
  ...props
}: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search provider networks…"
      emptyMessage="No provider networks found"
      useOptions={useProviderNetworkOptions}
    />
  );
}

function useAsnOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listAsns.useQuery({
    queryKey: ['asns', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200
    ? data.body.data.map((a) => ({
        value: a.id,
        label: a.description ? `${asnLabel(a.asn)} (${a.description})` : asnLabel(a.asn),
      }))
    : [];
}

export function AsnCombobox<T extends FieldValues>({ label = 'ASN', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search ASNs…"
      emptyMessage="No ASNs found"
      useOptions={useAsnOptions}
    />
  );
}

function usePrefixRoleOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listIpamRoles.useQuery({
    queryKey: ['ipam-roles', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((r) => ({ value: r.id, label: `${r.name} (${r.slug})` })) : [];
}

export function PrefixRoleCombobox<T extends FieldValues>({ label = 'Netplan role', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search roles…"
      emptyMessage="No roles found"
      useOptions={usePrefixRoleOptions}
    />
  );
}

function useRackRoleOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listDcimRackRoles.useQuery({
    queryKey: ['dcim-rack-roles', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((r) => ({ value: r.id, label: r.name })) : [];
}

export function RackRoleCombobox<T extends FieldValues>({ label = 'Role', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search rack roles…"
      emptyMessage="No rack roles found"
      useOptions={useRackRoleOptions}
    />
  );
}

function useManufacturerOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listManufacturers.useQuery({
    queryKey: ['manufacturers', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((m) => ({ value: m.id, label: m.name })) : [];
}

export function ManufacturerCombobox<T extends FieldValues>({ label = 'Manufacturer', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search manufacturers…"
      emptyMessage="No manufacturers found"
      useOptions={useManufacturerOptions}
    />
  );
}

function useDeviceModelOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listDeviceModels.useQuery({
    queryKey: ['device-models', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((m) => ({ value: m.id, label: deviceModelLabel(m) })) : [];
}

export function DeviceModelCombobox<T extends FieldValues>({ label = 'Model', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search device models…"
      emptyMessage="No device models found"
      useOptions={useDeviceModelOptions}
    />
  );
}

function usePrefixOptions(search: string, zoneId: string | undefined): ComboboxOption[] {
  const { data } = tsr.listPrefixes.useQuery({
    queryKey: ['prefixes', 'fk', zoneId, search],
    queryData: { query: { search: search || undefined, zoneId, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((p) => ({ value: p.id, label: p.prefix })) : [];
}

export function PrefixCombobox<T extends FieldValues>({
  label = 'Prefix',
  zoneId,
  placeholder = 'Search prefixes…',
  ...props
}: SeedableFkProps<T> & { zoneId?: string; disabled?: boolean; placeholder?: string }) {
  function usePrefixOptionsInZone(search: string) {
    return usePrefixOptions(search, zoneId);
  }
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder={placeholder}
      emptyMessage="No prefixes found"
      useOptions={usePrefixOptionsInZone}
    />
  );
}

function useVrfOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listVrfs.useQuery({
    queryKey: ['vrfs', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200
    ? data.body.data.map((v) => ({ value: v.id, label: v.rd ? `${v.name} (${v.rd})` : v.name }))
    : [];
}

export function VrfCombobox<T extends FieldValues>({
  label = 'VRF',
  placeholder = 'Search VRFs…',
  ...props
}: SeedableFkProps<T> & { placeholder?: string }) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder={placeholder}
      emptyMessage="No VRFs found"
      useOptions={useVrfOptions}
    />
  );
}

function useVlanOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listVlans.useQuery({
    queryKey: ['vlans', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((v) => ({ value: v.id, label: `${v.name} (${v.vid})` })) : [];
}

export function VlanCombobox<T extends FieldValues>({ label = 'VLAN', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search VLANs…"
      emptyMessage="No VLANs found"
      useOptions={useVlanOptions}
    />
  );
}

function useVlanGroupOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listVlanGroups.useQuery({
    queryKey: ['vlan-groups', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((g) => ({ value: g.id, label: g.name })) : [];
}

export function VlanGroupCombobox<T extends FieldValues>({
  label = 'VLAN group',
  ...props
}: SeedableFkProps<T> & { noneLabel?: string }) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search VLAN groups…"
      emptyMessage="No VLAN groups found"
      useOptions={useVlanGroupOptions}
    />
  );
}

function useBgpPeerGroupOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listBgpPeerGroups.useQuery({
    queryKey: ['bgp-peer-groups', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((g) => ({ value: g.id, label: g.name })) : [];
}

export function BgpPeerGroupCombobox<T extends FieldValues>({ label = 'Peer group', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search peer groups…"
      emptyMessage="No peer groups found"
      useOptions={useBgpPeerGroupOptions}
    />
  );
}

function usePrefixListOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listPrefixLists.useQuery({
    queryKey: ['prefix-lists', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((pl) => ({ value: pl.id, label: pl.name })) : [];
}

export function PrefixListCombobox<T extends FieldValues>({ label = 'Prefix list', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search prefix lists…"
      emptyMessage="No prefix lists found"
      useOptions={usePrefixListOptions}
    />
  );
}

const DEVICE_OPTION_PAGE = { pageSize: 20 };

/** Boss has no cross-role device read, so the picker searches each role's own list. */
export function useDeviceOptions(search: string): ComboboxOption[] {
  const query = { ...DEVICE_OPTION_PAGE, search: search || undefined };
  const options = { placeholderData: keepPreviousData };
  const servers = tsr.getServers.useQuery({
    queryKey: ['servers-active', 'fk', search],
    queryData: { query },
    ...options,
  });
  const zctrls = tsr.getZctrls.useQuery({ queryKey: ['zctrls', 'fk', search], queryData: { query }, ...options });
  const switches = tsr.listSwitches.useQuery({
    queryKey: ['switches', 'fk', search],
    queryData: { query },
    ...options,
  });
  const routers = tsr.listRouters.useQuery({ queryKey: ['routers', 'fk', search], queryData: { query }, ...options });
  const pdus = tsr.listPdus.useQuery({ queryKey: ['pdus', 'fk', search], queryData: { query }, ...options });
  const cdus = tsr.listCdus.useQuery({ queryKey: ['cdus', 'fk', search], queryData: { query }, ...options });
  const patchPanels = tsr.listPatchPanels.useQuery({
    queryKey: ['patch-panels', 'fk', search],
    queryData: { query },
    ...options,
  });
  const rackBrushes = tsr.listRackBrushes.useQuery({
    queryKey: ['rack-brushes', 'fk', search],
    queryData: { query },
    ...options,
  });

  const labelled = (rows: { id: string; name: string | null }[] | undefined, role: string) =>
    (rows ?? []).map((row) => ({ value: row.id, label: `${row.name ?? row.id} · ${role}` }));
  const roleRows = (rows: { deviceId: string; name: string }[] | undefined, role: string) =>
    labelled(
      rows?.map((row) => ({ id: row.deviceId, name: row.name })),
      role,
    );

  return [
    ...labelled(servers.data?.status === 200 ? servers.data.body.data : undefined, 'Server'),
    ...labelled(zctrls.data?.status === 200 ? zctrls.data.body.data : undefined, 'Zone Controller'),
    ...roleRows(switches.data?.status === 200 ? switches.data.body.data : undefined, 'Switch'),
    ...roleRows(routers.data?.status === 200 ? routers.data.body.data : undefined, 'Router'),
    ...roleRows(pdus.data?.status === 200 ? pdus.data.body.data : undefined, 'PDU'),
    ...roleRows(cdus.data?.status === 200 ? cdus.data.body.data : undefined, 'CDU'),
    ...roleRows(patchPanels.data?.status === 200 ? patchPanels.data.body.data : undefined, 'Patch panel'),
    ...roleRows(rackBrushes.data?.status === 200 ? rackBrushes.data.body.data : undefined, 'Rack brush'),
  ].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
}

export function DeviceCombobox<T extends FieldValues>({ label = 'Device', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search devices…"
      emptyMessage="No devices found"
      useOptions={useDeviceOptions}
    />
  );
}

export function RackableDeviceCombobox<T extends FieldValues>({
  rackId,
  label = 'Device',
  ...props
}: FkProps<T> & { rackId: string }) {
  const useOptions = (search: string): ComboboxOption[] => {
    const { data } = tsr.listRackableDevices.useQuery({
      queryKey: ['dcim-rack', rackId, 'rackable-devices', search],
      queryData: { params: { id: rackId }, query: { search: search || undefined } },
      placeholderData: keepPreviousData,
    });
    return data?.status === 200 ? data.body.data.map((d) => ({ value: d.id, label: d.name })) : [];
  };
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search unracked devices…"
      emptyMessage="No unracked devices in this zone"
      useOptions={useOptions}
    />
  );
}

function useIpAddressOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listIpAddresses.useQuery({
    queryKey: ['ip-addresses', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200
    ? data.body.data.map((ip) => ({ value: ip.id, label: `${ip.address} · ${ip.vrf?.name ?? 'Global'}` }))
    : [];
}

export function IpAddressCombobox<T extends FieldValues>({ label = 'IP address', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search IP addresses…"
      emptyMessage="No IP addresses found"
      useOptions={useIpAddressOptions}
    />
  );
}

export function InterfaceCombobox<T extends FieldValues>({
  deviceId,
  label = 'Interface',
  ...props
}: SeedableFkProps<T> & { deviceId?: string }) {
  const useOptions = (search: string): ComboboxOption[] => {
    const { data } = tsr.listDcimInterfaces.useQuery({
      queryKey: ['dcim-interfaces', 'fk', deviceId, search],
      queryData: { query: { deviceId, search: search || undefined, pageSize: 100 } },
      enabled: !!deviceId,
      placeholderData: keepPreviousData,
    });
    return data?.status === 200 ? data.body.data.map((iface) => ({ value: iface.id, label: iface.name })) : [];
  };
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      disabled={!deviceId}
      placeholder={deviceId ? 'Search interfaces…' : 'Select a device first'}
      emptyMessage="No interfaces on this device"
      useOptions={useOptions}
    />
  );
}

export function RearPortCombobox<T extends FieldValues>({
  control,
  name,
  deviceId,
  label = 'Rear port',
}: FkProps<T> & { deviceId?: string }) {
  const { data } = tsr.listDcimRearPorts.useQuery({
    queryKey: ['dcim-rear-ports', 'fk', deviceId],
    queryData: { query: { deviceId, pageSize: 100 } },
    enabled: !!deviceId,
  });
  const options = data?.status === 200 ? data.body.data.map((rp) => ({ value: rp.id, label: rp.name })) : [];
  return (
    <FormCombobox
      control={control}
      name={name}
      label={label}
      options={options}
      disabled={!deviceId}
      placeholder={deviceId ? 'Select a rear port' : 'Select a device first'}
    />
  );
}

export function usePowerPortOptions(deviceId: string | undefined): ComboboxOption[] {
  const { data } = tsr.listDcimPowerPorts.useQuery({
    queryKey: ['dcim-power-ports', 'fk', deviceId],
    queryData: { query: { deviceId, pageSize: 100 } },
    enabled: !!deviceId,
  });
  return data?.status === 200 ? data.body.data.map((port) => ({ value: port.id, label: port.name })) : [];
}

export function PowerPortCombobox<T extends FieldValues>({
  control,
  name,
  deviceId,
  label = 'Power port',
}: FkProps<T> & { deviceId?: string }) {
  return (
    <FormCombobox
      control={control}
      name={name}
      label={label}
      options={usePowerPortOptions(deviceId)}
      disabled={!deviceId}
      placeholder={deviceId ? 'Select the inlet that feeds this outlet' : 'Select a device first'}
    />
  );
}

export function useCircuitOptions(search: string): ComboboxOption[] {
  const { data } = tsr.listCircuits.useQuery({
    queryKey: ['circuits', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
  return data?.status === 200 ? data.body.data.map((circuit) => ({ value: circuit.id, label: circuit.cid })) : [];
}

export function CircuitCombobox<T extends FieldValues>({ label = 'Circuit', ...props }: SeedableFkProps<T>) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search circuits…"
      emptyMessage="No circuits found"
      useOptions={useCircuitOptions}
    />
  );
}

/** The sides of one circuit that can take a cable; a side on a provider network cannot (NetBox). */
export function CircuitSideCombobox<T extends FieldValues>({
  control,
  name,
  circuitId,
  label = 'Side',
}: FkProps<T> & { circuitId?: string }) {
  const { data } = tsr.getCircuit.useQuery({
    queryKey: ['circuit', circuitId],
    queryData: { params: { id: circuitId ?? '' } },
    enabled: !!circuitId,
  });
  const options =
    data?.status === 200
      ? data.body.terminations
          .filter((side) => !side.providerNetwork)
          .map((side) => ({ value: side.id, label: `Side ${side.termSide}` }))
      : [];
  return (
    <FormCombobox
      control={control}
      name={name}
      label={label}
      options={options}
      disabled={!circuitId}
      placeholder={circuitId ? 'Select a side' : 'Select a circuit first'}
      emptyMessage="No side of this circuit can take a cable"
    />
  );
}

export function useZoneSearchQuery(search: string) {
  return tsr.getZones.useQuery({
    queryKey: ['zones', 'fk', search],
    queryData: { query: { search: search || undefined, pageSize: 50 } },
    placeholderData: keepPreviousData,
  });
}

export function useZoneOptions(search: string): ComboboxOption[] {
  const { data } = useZoneSearchQuery(search);
  return data?.status === 200 ? data.body.data.map((z) => ({ value: z.id, label: z.name })) : [];
}

export function ZoneCombobox<T extends FieldValues>({
  label = 'Zone',
  ...props
}: SeedableFkProps<T> & { disabled?: boolean }) {
  return (
    <SearchFkCombobox
      {...props}
      label={label}
      placeholder="Search zones…"
      emptyMessage="No zones found"
      useOptions={useZoneOptions}
    />
  );
}
