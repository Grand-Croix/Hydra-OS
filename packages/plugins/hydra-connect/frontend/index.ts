import { defineFrontendModule } from '@hydrahost/plugin-sdk';

import { HydraConnectPage } from './hydra-connect-page';
import { UsageNoticeBanner } from './usage-notice-banner';

export default defineFrontendModule({
  rootRoute: {
    component: HydraConnectPage,
    label: 'Hydra Connect',
    description: 'Whether this hub reports anonymous usage events to Hydra Connect.',
  },
  slots: {
    'app-banner': [{ component: UsageNoticeBanner }],
  },
});
