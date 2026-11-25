import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceSnmpCredentialsCard } from '~/components/device-snmp-credentials-card';

export const Route = createFileRoute('/_app/dcim/switches/$deviceId/snmp-credentials')({
  staticData: { breadcrumb: 'SNMP Credentials' },
  component: SwitchSnmpCredentialsPage,
});

function SwitchSnmpCredentialsPage() {
  const { deviceId } = Route.useParams();
  useDocumentTitle('SNMP Credentials');

  return (
    <DeviceSnmpCredentialsCard
      deviceId={deviceId}
      description="The zone controller polls this switch over SNMP only with its own v3 credentials or v2c community; without them it is pinged but not polled. Secrets are sealed to the zone and only its zone controller can open them."
      emptyText="No SNMP credentials stored; this switch is pinged but not polled."
    />
  );
}
