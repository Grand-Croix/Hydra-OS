import { ZoneDnsConfigCard } from '@repo/domain-ui/dns/zone-dns-config-card';
import { ZoneDnsDomains } from '@repo/domain-ui/dns/zone-dns-domains';
import { createFileRoute } from '@tanstack/react-router';
import { HubDnsProvider } from '~/lib/dns-api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/dns/')({
  staticData: { breadcrumb: 'DNS' },
  component: ZoneDnsPage,
});

function ZoneDnsPage() {
  const { zoneId } = Route.useParams();

  return (
    <HubDnsProvider>
      <div className="space-y-4">
        <ZoneDnsConfigCard zoneId={zoneId} />
        <ZoneDnsDomains zoneId={zoneId} />
      </div>
    </HubDnsProvider>
  );
}
