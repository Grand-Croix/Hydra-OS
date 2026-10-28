import type { BgpSession } from '@repo/api-client';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { asnSessionSide } from '@repo/utils';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { entityIcon } from '~/components/entity-chip';
import { SessionsTable } from '../../../bgp/-sessions-table';

const SessionIcon = entityIcon('bgpSession');

export const Route = createFileRoute('/_app/ipam/asns/$asnId/sessions')({
  staticData: { breadcrumb: 'Sessions' },
  component: AsnSessions,
});

function AsnSessions() {
  const { asnId } = Route.useParams();
  const sideColumn = useMemo<ServerColumnDef<BgpSession>[]>(
    () => [{ id: 'side', header: 'Side', size: 100, cell: ({ row }) => asnSessionSide(row.original, asnId) }],
    [asnId],
  );
  return (
    <SessionsTable
      name="asn-sessions"
      filter={{ asnId }}
      extraColumns={sideColumn}
      emptyMessage="No sessions use this ASN"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SessionIcon className="h-5 w-5" />
            BGP sessions
          </CardTitle>
          <CardDescription>Sessions that use this ASN on either side; Side says which.</CardDescription>
        </CardHeader>
      }
    />
  );
}
