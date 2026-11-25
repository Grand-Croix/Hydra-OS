import { ReferenceCard } from '@repo/domain-ui/components/related-card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute } from '@tanstack/react-router';
import { Cable, Rocket, Server } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import {
  DEPLOYMENT_COLUMNS,
  PARENT_PREFIX_COLUMNS,
  PRIMARY_FOR_DEVICE_COLUMNS,
} from '~/components/ip-addresses/ip-address-references';
import { IpAddressAssignmentRows, IpAddressRows } from '~/components/ip-addresses/ip-address-rows';
import { useIpAddress } from '~/components/ip-addresses/use-ip-address';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';

const IpAddressIcon = entityIcon('ipAddress');
const PrefixIcon = entityIcon('prefix');

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/')({
  component: IpAddressOverview,
});

function IpAddressOverview() {
  const { ipAddressId } = Route.useParams();
  const { item: ipAddress } = useIpAddress(ipAddressId);
  if (!ipAddress) return null;

  return (
    <div className="space-y-4">
      <FactGrid>
        <FactCard icon={IpAddressIcon} title="IP address" description="Address, lifecycle, VRF and NAT pairing.">
          <SummaryRow label="Address">
            <span className="font-mono">{ipAddress.address}</span>
          </SummaryRow>
          <SummaryRow label="Status">
            <IpamStatusBadge status={ipAddress.status} />
          </SummaryRow>
          <IpAddressRows ipAddress={ipAddress} />
        </FactCard>
        <FactCard icon={Cable} title="Assignment" description="Interface the address is on and where its device sits.">
          <IpAddressAssignmentRows ipAddress={ipAddress} />
        </FactCard>
      </FactGrid>
      <ReferenceCard
        icon={PrefixIcon}
        title="Parent prefixes"
        description="Every prefix in the same VRF that contains this address, most specific first."
        emptyMessage="No prefix contains this address"
        columns={PARENT_PREFIX_COLUMNS}
        rows={ipAddress.parentPrefixes}
      />
      <ReferenceCard
        icon={Server}
        title="Devices"
        description="Devices that use this address as their primary IPv4, primary IPv6 or out-of-band IP."
        emptyMessage="No device uses this address as a primary or OOB IP"
        columns={PRIMARY_FOR_DEVICE_COLUMNS}
        rows={ipAddress.primaryForDevices}
      />
      <ReferenceCard
        icon={Rocket}
        title="Deployments"
        description="Deployments that hold this address as their public or private IP."
        emptyMessage="No deployment uses this address"
        columns={DEPLOYMENT_COLUMNS}
        rows={ipAddress.deployments}
      />
    </div>
  );
}
