import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { DeviceSnmpCredentialsCard } from '~/components/device-snmp-credentials-card';

export const Route = createFileRoute('/_app/dcim/pdus/$deviceId/snmp-credentials')({
  staticData: { breadcrumb: 'SNMP Credentials' },
  component: PduSnmpCredentialsPage,
});

function PduSnmpCredentialsPage() {
  const { deviceId } = Route.useParams();
  useDocumentTitle('SNMP Credentials');

  return (
    <DeviceSnmpCredentialsCard
      deviceId={deviceId}
      description="The zone controller polls this PDU with its own v3 credentials or v2c community; without either it uses the shared v2c community. Secrets are sealed to the zone and only its zone controller can open them."
      emptyText="No SNMP credentials stored; this PDU is polled with the shared v2c community."
    />
  );
}
