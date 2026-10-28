import { createFileRoute } from '@tanstack/react-router';
import { ProviderNetworkOverview } from './-overview';

export const Route = createFileRoute('/_app/circuits/provider-networks/$networkId/')({
  component: ProviderNetworkOverview,
});
