import { defineFrontendModule } from '@hydrahost/plugin-sdk';

import { NetbirdZoneAccessPage } from './netbird-zone-access-page';

export default defineFrontendModule({
  slots: {
    'sidebar-nav': [
      {
        label: 'Zone Access',
        to: '/plugins/netbird-zone-access',
        section: 'Networking',
        view: 'operator',
        requiredPermission: { resource: 'netbird', action: 'read' },
      },
    ],
  },
  rootRoute: {
    component: NetbirdZoneAccessPage,
    label: 'NetBird Zone Access',
    description:
      'Reconcile, plan and inspect the NetBird objects of any zone, and issue just-in-time access grants across every zone.',
  },
});
