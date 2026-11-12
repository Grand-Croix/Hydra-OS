import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { createFileRoute } from '@tanstack/react-router';
import { LayoutDashboard } from 'lucide-react';

import { usePluginRegistry } from '~/plugin-host/plugin-registry-provider';
import { PluginSlot } from '~/plugin-host/plugin-slot';

export const Route = createFileRoute('/_app/dashboard')({
  staticData: { breadcrumb: 'Dashboard' },
  component: DashboardPage,
});

export function DashboardPage() {
  useDocumentTitle('Dashboard');
  const pluginRegistry = usePluginRegistry();
  // a replacing plugin owns the whole slot, so core adds neither the grid nor the placeholder
  if (pluginRegistry.regions?.has('dashboard-widget')) return <PluginSlot name="dashboard-widget" />;
  const hasWidgets = (pluginRegistry.slots.get('dashboard-widget') ?? []).length > 0;

  if (hasWidgets) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <PluginSlot name="dashboard-widget" />
      </div>
    );
  }

  return (
    <Card className="mx-auto mt-16 max-w-lg">
      <CardHeader className="items-center text-center">
        <LayoutDashboard className="text-accent mb-2 size-8" />
        <CardTitle>Dashboard</CardTitle>
        <CardDescription>Coming soon.</CardDescription>
      </CardHeader>
      <CardContent className="text-text-muted text-center font-mono text-sm">
        Shortcuts, alerts and recently viewed pages will land here. Until then, use the sidebar or press ⌘K to jump
        anywhere.
      </CardContent>
    </Card>
  );
}
