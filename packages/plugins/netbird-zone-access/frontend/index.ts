import { defineFrontendModule } from '@hydrahost/plugin-sdk';

import { NetbirdZoneAccessPage } from './netbird-zone-access-page';

export default defineFrontendModule({
  slots: {
    'sidebar-nav': [{ label: 'Zone Access', to: '/plugins/netbird-zone-access', section: 'Networking' }],
  },
  rootRoute: {
    component: NetbirdZoneAccessPage,
    label: 'NetBird Zone Access',
    description: 'Request just-in-time NetBird access to a zone and review the grants currently active for you.',
  },
});
