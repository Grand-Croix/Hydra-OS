import { ZoneServiceTuningCard } from '@repo/domain-ui/dhcp/zone-service-tuning-card';
import { createFileRoute } from '@tanstack/react-router';
import { HubDhcpProvider } from '~/lib/dhcp-api';
import { ZoneLiveOsCard } from './-live-os-card';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/service-tuning')({
  staticData: { breadcrumb: 'Service tuning' },
  component: ZoneServiceTuningPage,
});

function ZoneServiceTuningPage() {
  const { zoneId } = Route.useParams();

  return (
    <HubDhcpProvider>
      <ZoneServiceTuningCard zoneId={zoneId} canEdit>
        <ZoneLiveOsCard zoneId={zoneId} />
      </ZoneServiceTuningCard>
    </HubDhcpProvider>
  );
}
