import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { rootEsmFrontendManifest } from '../../../../../packages/plugins-config/fixtures/operator-root/plugin-root-esm/frontend.js';

describe('an operator-root plugin frontend', () => {
  it('renders with the host React and the host router', async () => {
    const loaded = await rootEsmFrontendManifest.frontend();
    const module = 'default' in loaded ? loaded.default : loaded;
    const Page = module.rootRoute?.component;
    if (Page === undefined) throw new Error('the fixture frontend has no root route');
    const rootRoute = createRootRoute({ component: () => <Page pluginId="root-esm" splat="" /> });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({ initialEntries: ['/plugins/root-esm'] }),
    });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('root-esm frontend at /plugins/root-esm')).toBeInTheDocument();
  });
});
