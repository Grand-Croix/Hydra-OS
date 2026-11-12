import type { BgpSession } from '@repo/api-client';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { entityIcon } from '~/components/entity-chip';
import { SessionsTable } from '../../../bgp/-sessions-table';

const SessionIcon = entityIcon('bgpSession');

export const Route = createFileRoute('/_app/ipam/ip-addresses/$ipAddressId/bgp-sessions')({
  staticData: { breadcrumb: 'BGP sessions' },
  component: IpAddressSessions,
});

function IpAddressSessions() {
  const { ipAddressId } = Route.useParams();
  const sideColumn = useMemo<ServerColumnDef<BgpSession>[]>(
    () => [
      {
        id: 'side',
        header: 'Side',
        size: 100,
        cell: ({ row }) => (row.original.localAddress?.id === ipAddressId ? 'Local' : 'Remote'),
      },
    ],
    [ipAddressId],
  );
  return (
    <SessionsTable
      name="ip-address-sessions"
      filter={{ addressId: ipAddressId }}
      extraColumns={sideColumn}
      emptyMessage="No BGP sessions use this address"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SessionIcon className="h-5 w-5" />
            BGP sessions
          </CardTitle>
          <CardDescription>
            Sessions that use this address as their local or remote end; Side says which.
          </CardDescription>
        </CardHeader>
      }
    />
  );
}
