import { Toaster } from '@repo/ui/components/sonner';
import { ThemeProvider } from '@repo/ui/theme-provider';
import { TanStackDevtools } from '@tanstack/react-devtools';
import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';
import { NotFound } from '~/components/not-found';
import { RouteError } from '~/components/route-error';
import { BRAND } from '~/lib/branding';

export interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootComponent,
  errorComponent: ({ error, reset }) => <RouteError error={error} reset={reset} />,
  notFoundComponent: NotFound,
});

function RootComponent() {
  return (
    <ThemeProvider>
      <TanStackDevtools config={{ customTrigger: <DevtoolsTrigger /> }} />
      <Outlet />
      <Toaster position="bottom-right" richColors closeButton />
    </ThemeProvider>
  );
}

function DevtoolsTrigger() {
  return (
    <span className="border-border bg-bg-secondary flex size-9 items-center justify-center rounded-md border opacity-50 shadow-sm transition-opacity hover:opacity-100">
      <BRAND.LogoMark className="h-5 w-auto" />
    </span>
  );
}
