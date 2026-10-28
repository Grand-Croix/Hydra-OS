import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { UtilizationBar } from '@repo/ui/components/utilization-bar';
import { ipRangeUtilization } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { ListTree, Network } from 'lucide-react';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { PrefixBondParametersCard } from '~/components/prefix-bond-parameters-card';
import { PrefixDhcpSummaryCard } from '~/components/prefix-dhcp-summary-card';
import { PrefixTreeCard } from '~/components/prefixes/prefix-tree-card';
import { usePrefix } from '~/components/prefixes/use-prefix';
import { AddressChip, SummaryChip } from '~/components/summary-chips';
import { IpamRoleBadge, IpamStatusBadge } from '~/components/vlans/vlan-cells';

const PrefixIcon = entityIcon('prefix');

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/')({
  component: PrefixOverview,
});

function PrefixOverview() {
  const { prefixId } = Route.useParams();
  const { item: prefix } = usePrefix(prefixId);
  if (!prefix) return null;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FactCard icon={PrefixIcon} title="Prefix" description="Network, lifecycle, usage and what it is used for.">
          <SummaryRow label="Prefix">
            <span className="font-mono">{prefix.prefix}</span>
          </SummaryRow>
          <SummaryRow label="Status">
            <IpamStatusBadge status={prefix.status} />
          </SummaryRow>
          <SummaryRow label="Role">{prefix.role && <IpamRoleBadge role={prefix.role} />}</SummaryRow>
          <SummaryRow label="IPAM role">
            <SummaryChip kind="ipamRole" summary={prefix.prefixRole} />
          </SummaryRow>
          <SummaryRow label="Utilization">
            <UtilizationBar
              percent={prefix.utilization.percent}
              label={ipRangeUtilization({ size: prefix.utilization.size, usedCount: prefix.utilization.used })}
              className="w-72"
            />
          </SummaryRow>
          <SummaryRow label="Enable VLAN tag">{prefix.enableVlanTag ? 'Yes' : 'No'}</SummaryRow>
          <SummaryRow label="Description">{prefix.description}</SummaryRow>
        </FactCard>
        <FactCard icon={Network} title="Placement" description="Where the prefix routes and what it nests under.">
          <SummaryRow label="VRF">
            <SummaryChip kind="vrf" summary={prefix.vrf} />
          </SummaryRow>
          <SummaryRow label="Zone">
            <SummaryChip kind="zone" summary={prefix.zone} />
          </SummaryRow>
          <SummaryRow label="VLAN">
            <SummaryChip kind="vlan" summary={prefix.vlan} />
          </SummaryRow>
          <SummaryRow label="Parent prefix">
            {prefix.parent && <EntityChip kind="prefix" id={prefix.parent.id} label={prefix.parent.prefix} />}
          </SummaryRow>
          <SummaryRow label="Associated prefix">
            {prefix.associatedPrefix && (
              <EntityChip kind="prefix" id={prefix.associatedPrefix.id} label={prefix.associatedPrefix.prefix} />
            )}
          </SummaryRow>
          <SummaryRow label="Gateway">
            <AddressChip summary={prefix.gatewayIp} />
          </SummaryRow>
        </FactCard>
      </div>
      <PrefixTreeCard
        scope={{ rootId: prefix.parent?.id ?? prefix.id }}
        activeId={prefix.id}
        header={
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ListTree className="h-5 w-5" />
              Hierarchy
            </CardTitle>
            <CardDescription>This prefix in its parent, with the prefixes nested inside it.</CardDescription>
          </CardHeader>
        }
      />
      <PrefixBondParametersCard prefixId={prefixId} bondParameters={prefix.bondParameters} />
      <PrefixDhcpSummaryCard prefixId={prefixId} />
    </div>
  );
}
