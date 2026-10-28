import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { SessionsTable } from '../../-sessions-table';

const SessionIcon = entityIcon('bgpSession');

export const Route = createFileRoute('/_app/bgp/peer-groups/$peerGroupId/sessions')({
  staticData: { breadcrumb: 'Sessions' },
  component: BgpPeerGroupSessions,
});

function BgpPeerGroupSessions() {
  const { peerGroupId } = Route.useParams();
  return (
    <SessionsTable
      name="peer-group-sessions"
      filter={{ peerGroupId }}
      hide="peerGroup"
      emptyMessage="No sessions"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SessionIcon className="h-5 w-5" />
            Sessions
          </CardTitle>
          <CardDescription>BGP sessions that inherit the group policy.</CardDescription>
        </CardHeader>
      }
    />
  );
}
