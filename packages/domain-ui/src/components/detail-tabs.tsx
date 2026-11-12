import { useLocation } from '@tanstack/react-router';

import { activeTab, type ServerTab, tabHref } from '../hooks/server-tabs';
import { ResponsiveNavTabs } from './responsive-nav-tabs';

interface DetailTabsProps {
  /** The detail page's own URL; each tab lives at `${basePath}/${segment}`. */
  basePath: string;
  tabs: readonly ServerTab[];
}

/** Tab strip for a detail page whose tabs are child routes; hidden on sub-pages that are no tab (edit, dialogs). */
export function DetailTabs({ basePath, tabs }: DetailTabsProps) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const active = activeTab(pathname, basePath, tabs);
  if (!active) return null;
  return (
    <ResponsiveNavTabs
      tabs={tabs.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
      activeValue={tabHref(basePath, active)}
    />
  );
}
