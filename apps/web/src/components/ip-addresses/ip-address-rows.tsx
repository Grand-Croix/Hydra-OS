import type { IpAddressRead } from '@repo/api-client';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { EntityChip } from '~/components/entity-chip';
import { AddressChip, DeviceChip, SummaryChip } from '~/components/summary-chips';

/** Address facts shared by the side panel and the overview card. */
export function IpAddressRows({ ipAddress }: { ipAddress: IpAddressRead }) {
  const { parentPrefix } = ipAddress;
  return (
    <>
      <SummaryRow label="DNS name">{ipAddress.dnsName}</SummaryRow>
      <SummaryRow label="VRF">
        <SummaryChip kind="vrf" summary={ipAddress.vrf} empty="Global" />
      </SummaryRow>
      <SummaryRow label="Parent prefix">
        {parentPrefix && <EntityChip kind="prefix" id={parentPrefix.id} label={parentPrefix.prefix} />}
      </SummaryRow>
      <SummaryRow label="NAT inside">
        <AddressChip summary={ipAddress.natInside} />
      </SummaryRow>
      <SummaryRow label="NAT outside">
        {ipAddress.natOutside.length > 0 ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {ipAddress.natOutside.map((outside) => (
              <AddressChip key={outside.id} summary={outside} />
            ))}
          </div>
        ) : null}
      </SummaryRow>
      <SummaryRow label="Organization">
        <SummaryChip kind="organization" summary={ipAddress.organization} />
      </SummaryRow>
    </>
  );
}

/** Interface, device, rack and zone the address sits on. */
export function IpAddressAssignmentRows({ ipAddress }: { ipAddress: IpAddressRead }) {
  const device = ipAddress.interface?.device ?? null;
  return (
    <>
      <SummaryRow label="Interface">
        <SummaryChip kind="interface" summary={ipAddress.interface} />
      </SummaryRow>
      <SummaryRow label="Device">
        <DeviceChip summary={device} />
      </SummaryRow>
      <SummaryRow label="Rack">
        <SummaryChip kind="rack" summary={device?.rack ?? null} />
      </SummaryRow>
      <SummaryRow label="Zone">
        <SummaryChip kind="zone" summary={device?.zone ?? null} />
      </SummaryRow>
    </>
  );
}
