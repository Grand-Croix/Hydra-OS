import { defineFrontendModule } from '@hydrahost/plugin-sdk';

import { GreetingWidget } from './greeting-widget';
import { OverviewPage } from './pages/overview';
import { pluginHref } from './router';
import { routes } from './routes';

export default defineFrontendModule({
  slots: {
    'dashboard-widget': [{ component: GreetingWidget, label: 'Greetings' }],
    'sidebar-nav': [
      { label: 'Overview', to: pluginHref('/'), section: 'Reference' },
      { label: 'About', to: pluginHref('/about'), section: 'Reference' },
      { label: 'Topics', to: pluginHref('/topics'), section: 'Reference' },
    ],
  },
  rootRoute: {
    component: OverviewPage,
    label: 'Hello World',
    description:
      'Reference plugin demonstrating the full plugin contract — schema, migrations, endpoint, slot widget, sidebar nav, and a nested route table with a lazy page.',
  },
  routes,
});
