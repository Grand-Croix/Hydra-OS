import type { IpAddressDetail } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Cable, Clock, Info } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { IpAddressAssignmentRows, IpAddressRows } from '~/components/ip-addresses/ip-address-rows';
import { useIpAddress } from '~/components/ip-addresses/use-ip-address';
import { PermittedAction } from '~/components/permitted-action';
import { IpamStatusBadge } from '~/components/vlans/vlan-cells';

export const ipAddressPanel = definePanel<IpAddressDetail>(entityIcon('ipAddress'), {
  useItem: useIpAddress,
  title: (ipAddress) => ipAddress.address,
  status: (ipAddress) => <IpamStatusBadge status={ipAddress.status} />,
  counts: (ipAddress) => [
    { label: 'Parent prefixes', value: ipAddress.parentPrefixes.length },
    { label: 'Primary for devices', value: ipAddress.primaryForDevices.length },
    { label: 'Deployments', value: ipAddress.deployments.length },
  ],
  sections: (ipAddress) => (
    <>
      <DetailSection icon={Info} title="IP address">
        <IpAddressRows ipAddress={ipAddress} />
        <SummaryRow label="Tags">
          <TagChips tags={ipAddress.tags} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Cable} title="Assignment">
        <IpAddressAssignmentRows ipAddress={ipAddress} />
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(ipAddress.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(ipAddress.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (ipAddress) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink
          disabled={pending}
          variant="outline"
          to="/ipam/ip-addresses/$ipAddressId/edit"
          params={{ ipAddressId: ipAddress.id }}
        >
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (ipAddress) =>
    linkOptions({ to: '/ipam/ip-addresses/$ipAddressId', params: { ipAddressId: ipAddress.id } }),
});
