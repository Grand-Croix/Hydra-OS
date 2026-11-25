import type { IpAddressSummary, PrefixVrrpBinding } from '@repo/api-client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { DataTable } from '@repo/ui/components/data-table';
import { SummaryRow } from '@repo/ui/components/detail-section';
import type { ColumnDef } from '@tanstack/react-table';
import { RadioTower } from 'lucide-react';
import { EntityChip } from '~/components/entity-chip';
import { AddressChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

const columns: ColumnDef<PrefixVrrpBinding>[] = [
  {
    id: 'zctrl',
    header: 'Zone Controller',
    cell: ({ row }) => <EntityChip kind="bridge" id={row.original.bridge.id} label={row.original.bridge.name} />,
  },
  {
    id: 'iface',
    header: 'Interface',
    cell: ({ row }) => <span className="font-mono text-sm">{row.original.iface}</span>,
  },
];

interface PrefixVrrpBindingsCardProps {
  prefixId: string;
  vrrpVip: IpAddressSummary | null;
  zoneId: string | null;
}

export function PrefixVrrpBindingsCard({ prefixId, vrrpVip, zoneId }: PrefixVrrpBindingsCardProps) {
  const { data, isPending, isError } = tsr.getPrefixVrrpBindings.useQuery({
    queryKey: ['prefix', prefixId, 'vrrp-bindings'],
    queryData: { params: { id: prefixId } },
    enabled: zoneId !== null,
  });
  const bindings = data?.status === 200 ? data.body : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <RadioTower className="h-5 w-5" />
          VRRP bindings
        </CardTitle>
        <CardDescription>The floating IP and the NIC each zone controller in the zone binds it on.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {zoneId === null ? (
          <p className="text-text-muted text-sm">Assign this prefix to a zone to configure VRRP.</p>
        ) : (
          <>
            <SummaryRow label="VIP">
              <AddressChip summary={vrrpVip} />
            </SummaryRow>
            <DataTable
              columns={columns}
              data={bindings}
              emptyMessage={
                isPending ? 'Loading…' : isError ? 'Failed to load VRRP bindings' : 'No zone controllers bound'
              }
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}
