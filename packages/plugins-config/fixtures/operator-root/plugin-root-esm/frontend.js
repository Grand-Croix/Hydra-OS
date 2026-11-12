import { useRouterState } from '@tanstack/react-router';
import { createElement } from 'react';

function RootEsmPage() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return createElement('p', null, `root-esm frontend at ${pathname}`);
}

export const rootEsmFrontendManifest = {
  id: 'root-esm',
  version: '1.0.0',
  frontend: () => Promise.resolve({ default: { rootRoute: { component: RootEsmPage, label: 'Root ESM' } } }),
};
