import { createFileRoute } from '@tanstack/react-router';
import { useCallback } from 'react';

import { CommissionPage } from '@repo/domain-ui/commissioning/commission-page';
import { CommissioningApiProvider } from '@repo/domain-ui/commissioning/commissioning-api';
import { parseCommissionSearch, type CommissionSearch } from '@repo/domain-ui/commissioning/search';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';

import { tsr } from '~/lib/api';
import { useHubCommissioningApi } from '~/lib/commissioning-api';
import { HubZoneOnboardingDiagnosticsProvider } from '~/lib/diagnostics-api';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/commission')({
  validateSearch: parseCommissionSearch,
  staticData: {
    breadcrumb: 'Commission',
    description: 'Scan management subnets and commission discovered devices',
    hideZoneHeader: true,
  },
  component: CommissionZoneRoute,
});

function CommissionZoneRoute() {
  const { zoneId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const setSearch = useCallback(
    (patch: Partial<CommissionSearch>) => {
      void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
    },
    [navigate],
  );
  const { data: zoneData } = tsr.getZoneById.useQuery({
    queryKey: ['zone', zoneId],
    queryData: { params: { zoneId } },
  });
  const zone = zoneData?.status === 200 ? zoneData.body : null;
  useDocumentTitle(`${zone?.name ?? 'Zone'} - Commission`);
  const api = useHubCommissioningApi();

  return (
    <HubZoneOnboardingDiagnosticsProvider zoneId={zoneId}>
      <CommissioningApiProvider api={api}>
        <CommissionPage zoneId={zoneId} search={search} setSearch={setSearch} />
      </CommissioningApiProvider>
    </HubZoneOnboardingDiagnosticsProvider>
  );
}
