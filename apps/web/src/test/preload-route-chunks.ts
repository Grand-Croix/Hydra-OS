import type { AnyRoute } from '@tanstack/react-router';

function isLazy(component: unknown): component is { preload: () => Promise<void> } {
  return typeof component === 'function' && 'preload' in component && typeof component.preload === 'function';
}

export async function preloadRouteChunks(...routes: AnyRoute[]) {
  await Promise.all(
    routes.flatMap(({ options }) =>
      [options.component, options.errorComponent, options.notFoundComponent, options.pendingComponent].map(
        (component) => (isLazy(component) ? component.preload() : undefined),
      ),
    ),
  );
}
