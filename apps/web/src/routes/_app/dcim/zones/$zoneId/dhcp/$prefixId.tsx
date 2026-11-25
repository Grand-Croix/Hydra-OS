import { PrefixDhcpDetail } from '@repo/domain-ui/dhcp/prefix-dhcp-detail';
import { createFileRoute } from '@tanstack/react-router';
import { HubDhcpProvider } from '~/lib/dhcp-api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/dhcp/$prefixId')({
  staticData: { breadcrumb: 'DHCP' },
  component: ZoneDhcpDetail,
});

function ZoneDhcpDetail() {
  const { prefixId, zoneId } = Route.useParams();

  return (
    <HubDhcpProvider>
      <PrefixDhcpDetail zoneId={zoneId} prefixId={prefixId} canEdit />
    </HubDhcpProvider>
  );
}
