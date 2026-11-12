import type { DcimInterfaceDetail } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ConnectionPathBadge } from '@repo/ui/components/connection-card';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { linkOptions } from '@tanstack/react-router';
import { Cable, Info, Network, Tag } from 'lucide-react';
import { CableCell, FarEndCell } from '~/components/connection-card';
import { entityIcon } from '~/components/entity-chip';
import { DeviceChip } from '~/components/summary-chips';
import { EnabledBadge, IpAddressChips } from './interface-cells';
import { interfaceTypeLabel } from './interface-format';
import { useInterface } from './use-interface';

export const interfacePanel = definePanel<DcimInterfaceDetail>(entityIcon('interface'), {
  useItem: useInterface,
  title: (iface) => iface.name,
  status: (iface) => <ConnectionPathBadge status={iface.pathStatus} />,
  counts: (iface) => [{ label: 'IP addresses', value: iface.ipAddresses.length }],
  sections: (iface) => (
    <>
      <DetailSection icon={Info} title="Interface">
        <SummaryRow label="Device">
          <DeviceChip summary={iface.device} />
        </SummaryRow>
        <SummaryRow label="Type">{interfaceTypeLabel(iface.type)}</SummaryRow>
        <SummaryRow label="Enabled">
          <EnabledBadge enabled={iface.enabled} />
        </SummaryRow>
        <SummaryRow label="MAC">{iface.macAddress}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Network} title="IP addresses">
        <IpAddressChips ips={iface.ipAddresses} />
      </DetailSection>
      <DetailSection icon={Cable} title="Connection">
        <SummaryRow label="Cable">
          <CableCell connection={iface} />
        </SummaryRow>
        <SummaryRow label="Far end">
          <FarEndCell connection={iface} />
        </SummaryRow>
      </DetailSection>
      <DetailSection icon={Tag} title="Tags">
        <TagChips tags={iface.tags} />
      </DetailSection>
    </>
  ),
  actions: (iface) => (
    <ButtonLink variant="outline" to="/dcim/interfaces/$interfaceId/edit" params={{ interfaceId: iface.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (iface) => linkOptions({ to: '/dcim/interfaces/$interfaceId', params: { interfaceId: iface.id } }),
});
