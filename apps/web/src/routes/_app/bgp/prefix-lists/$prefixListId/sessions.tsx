import type { BgpSession } from '@repo/api-client';
import type { ServerColumnDef } from '@repo/domain-ui/hooks/use-server-table';
import { Badge } from '@repo/ui/components/badge';
import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { entityIcon } from '~/components/entity-chip';
import { SessionsTable } from '../../-sessions-table';

const SessionIcon = entityIcon('bgpSession');

function directionColumn(prefixListId: string): ServerColumnDef<BgpSession> {
  return {
    id: 'direction',
    header: 'Direction',
    size: 110,
    cell: ({ row }) => {
      const inbound = row.original.prefixListIn?.id === prefixListId;
      const outbound = row.original.prefixListOut?.id === prefixListId;
      return <Badge variant="outline">{inbound && outbound ? 'In + Out' : inbound ? 'In' : 'Out'}</Badge>;
    },
  };
}

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId/sessions')({
  staticData: { breadcrumb: 'Sessions' },
  component: PrefixListSessions,
});

function PrefixListSessions() {
  const { prefixListId } = Route.useParams();
  const extraColumns = useMemo(() => [directionColumn(prefixListId)], [prefixListId]);
  return (
    <SessionsTable
      name="prefix-list-sessions"
      filter={{ prefixListId }}
      extraColumns={extraColumns}
      emptyMessage="No sessions"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SessionIcon className="h-5 w-5" />
            Sessions
          </CardTitle>
          <CardDescription>BGP sessions filtering with this list, inbound or outbound.</CardDescription>
        </CardHeader>
      }
    />
  );
}
