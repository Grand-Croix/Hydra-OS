import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { PageHeader } from '@repo/ui/components/page-header';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, useLocation, useMatches } from '@tanstack/react-router';
import type { DeviceRoleConfig, RoleDevice } from './device-roles';

/** The role's list header with its Active / Decommissioned views; detail routes render bare. */
export function DeviceListLayout<D extends RoleDevice>({ config }: { config: DeviceRoleConfig<D> }) {
  useDocumentTitle(config.plural);
  const isDetailPage = useMatches({ select: (matches) => matches.some((m) => m.routeId.includes('$deviceId')) });
  const pathname = useLocation({ select: (location) => location.pathname });

  if (isDetailPage) return <Outlet />;

  const decommissionedPath = `${config.listPath}/decommissioned`;
  return (
    <div className="space-y-6">
      <PageHeader title={config.plural} description={config.description}>
        <ResponsiveNavTabs
          tabs={[
            { name: 'Active', href: config.listPath },
            { name: 'Decommissioned', href: decommissionedPath },
          ]}
          activeValue={pathname.endsWith('/decommissioned') ? decommissionedPath : config.listPath}
        />
      </PageHeader>
      <Outlet />
    </div>
  );
}
