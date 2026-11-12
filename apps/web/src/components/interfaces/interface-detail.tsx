import type { DcimInterfaceDetail } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { INTERFACE_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { Button } from '@repo/ui/components/button';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, Cpu, GitBranch, Network, Pencil, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { ConnectionCard } from '~/components/connection-card';
import { formatSpeed } from '~/components/device-interfaces.utils';
import { EmptyCell } from '~/components/empty-cell';
import { EntityChip, entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { DeviceChip, SummaryChip } from '~/components/summary-chips';
import { TagsEditor } from '~/components/tags-editor';
import { usePermissions } from '~/hooks/use-permissions';
import { AddIpPopover } from './add-ip-form';
import { EnabledBadge } from './interface-cells';
import { interfaceTypeLabel, isConnected } from './interface-format';
import { invalidateInterface, useInterface } from './use-interface';

const InterfaceIcon = entityIcon('interface');

const yesNo = (value: boolean | null) => (value === null ? null : value ? 'Yes' : 'No');

export function InterfaceDetailLayout({ interfaceId, children }: { interfaceId: string; children: ReactNode }) {
  const { item: iface, isPending } = useInterface(interfaceId);
  const { gate } = usePermissions();
  const edit = gate('dcim', 'update');
  const remove = gate('dcim', 'delete');
  useDocumentTitle(iface?.name ?? 'Interface');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!iface) {
    return <p className="text-text-muted py-8 text-center">Interface not found.</p>;
  }

  const typeLabel = interfaceTypeLabel(iface.type);

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={iface.name} />}
        description={iface.description ?? undefined}
        meta={
          <div className="flex flex-wrap items-center gap-2">
            <DeviceChip summary={iface.device} />
            {typeLabel ? <Badge variant="outline">{typeLabel}</Badge> : null}
            <EnabledBadge enabled={iface.enabled} />
            {isConnected(iface) ? (
              <Badge variant="success" size="sm">
                Connected
              </Badge>
            ) : null}
            {iface.linkOperUp ? (
              <Badge variant="info" size="sm">
                Link up
              </Badge>
            ) : null}
          </div>
        }
        tags={<TagsEditor key={iface.id} objectType="INTERFACE" objectId={iface.id} />}
        actions={
          <>
            {edit.visible ? (
              <ButtonLink
                variant="outline"
                size="sm"
                disabled={edit.disabled}
                to="/dcim/interfaces/$interfaceId/edit"
                params={{ interfaceId }}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </ButtonLink>
            ) : null}
            {remove.visible ? (
              <ButtonLink
                variant="destructive"
                size="sm"
                disabled={remove.disabled}
                to="/dcim/interfaces/$interfaceId/delete"
                params={{ interfaceId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </ButtonLink>
            ) : null}
          </>
        }
      >
        <DetailTabs basePath={`/dcim/interfaces/${interfaceId}`} tabs={INTERFACE_TABS} />
      </PageHeader>
      {children}
    </div>
  );
}

function MembersTable({ title, members }: { title: string; members: DcimInterfaceDetail['children'] }) {
  return (
    <FactCard icon={GitBranch} title={title}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Enabled</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((member) => (
            <TableRow key={member.id}>
              <TableCell>
                <EntityChip kind="interface" id={member.id} label={member.name} />
              </TableCell>
              <TableCell>{interfaceTypeLabel(member.type) ?? <EmptyCell />}</TableCell>
              <TableCell>
                <EnabledBadge enabled={member.enabled} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </FactCard>
  );
}

function IpAddressesCard({ iface }: { iface: DcimInterfaceDetail }) {
  const queryClient = useQueryClient();
  const { can } = usePermissions();

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Network className="h-5 w-5" />
          IP addresses
        </CardTitle>
        {can('ipam', 'create') ? (
          <CardAction>
            <AddIpPopover interfaceId={iface.id} onAssigned={() => invalidateInterface(queryClient, iface.id)}>
              <Button variant="outline" size="sm">
                <Plus className="h-4 w-4" />
                Add IP
              </Button>
            </AddIpPopover>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent>
        {iface.ipAddresses.length === 0 ? (
          <p className="text-text-muted text-sm">No IP addresses assigned.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Address</TableHead>
                <TableHead>VRF</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>DNS name</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {iface.ipAddresses.map((ip) => (
                <TableRow key={ip.id}>
                  <TableCell>
                    <EntityChip kind="ipAddress" id={ip.id} label={ip.address} />
                  </TableCell>
                  <TableCell>
                    <SummaryChip kind="vrf" summary={ip.vrf} />
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline" size="sm">
                      {ip.status}
                    </Badge>
                  </TableCell>
                  <TableCell>{ip.dnsName || <EmptyCell />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export function InterfaceDetailOverview({ interfaceId }: { interfaceId: string }) {
  const queryClient = useQueryClient();
  const { item: iface } = useInterface(interfaceId);
  if (!iface) return null;

  const observed: Array<[string, ReactNode]> = [
    ['Operational state', iface.operstate],
    ['Link oper up', yesNo(iface.linkOperUp)],
    ['Link physical up', yesNo(iface.linkPhysicalUp)],
    ['Driver', iface.driver],
    ['Port state', iface.portState],
    ['PCI device', iface.pciDeviceId],
    ['LLDP neighbor', iface.lldpNeighborName],
    ['LLDP port', iface.lldpNeighborPort],
    ['LLDP description', iface.lldpNeighborDescr],
    ['LLDP management IP', iface.lldpNeighborMgmtIp],
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <FactCard icon={InterfaceIcon} title="Interface">
            <SummaryRow label="Name">{iface.name}</SummaryRow>
            <SummaryRow label="Type">{interfaceTypeLabel(iface.type)}</SummaryRow>
            <SummaryRow label="Speed">{iface.speed ? formatSpeed(iface.speed) : null}</SummaryRow>
            <SummaryRow label="MTU">{iface.mtu}</SummaryRow>
            <SummaryRow label="Enabled">{yesNo(iface.enabled)}</SummaryRow>
            <SummaryRow label="Management only">{yesNo(iface.mgmtOnly)}</SummaryRow>
            <SummaryRow label="Mode">{iface.mode}</SummaryRow>
            <SummaryRow label="MAC">{iface.macAddress}</SummaryRow>
            <SummaryRow label="Description">{iface.description}</SummaryRow>
          </FactCard>
          <FactCard icon={GitBranch} title="Related">
            <SummaryRow label="Parent">
              <SummaryChip kind="interface" summary={iface.parent} />
            </SummaryRow>
            <SummaryRow label="LAG">
              <SummaryChip kind="interface" summary={iface.lag} />
            </SummaryRow>
          </FactCard>
          {iface.children.length > 0 ? <MembersTable title="Child interfaces" members={iface.children} /> : null}
          {iface.lagMembers.length > 0 ? <MembersTable title="LAG members" members={iface.lagMembers} /> : null}
          {observed.some(([, value]) => value !== null) ? (
            <FactCard icon={Activity} title="Observed">
              {observed.map(([label, value]) => (
                <SummaryRow key={label} label={label}>
                  {value}
                </SummaryRow>
              ))}
            </FactCard>
          ) : null}
          {iface.linkType === 'INFINIBAND' ? (
            <FactCard icon={Cpu} title="InfiniBand">
              <SummaryRow label="GUID">{iface.guid}</SummaryRow>
              <SummaryRow label="Max speed">
                {iface.maxSpeedGbps === null ? null : `${iface.maxSpeedGbps} Gbps`}
              </SummaryRow>
            </FactCard>
          ) : null}
        </div>
        <div className="space-y-4">
          <ConnectionCard
            port={{ type: 'INTERFACE', id: iface.id, deviceId: iface.deviceId }}
            connection={iface}
            markConnected={iface.markConnected}
            onChanged={() => void invalidateInterface(queryClient, iface.id)}
          />
          <IpAddressesCard iface={iface} />
        </div>
      </div>
    </div>
  );
}
