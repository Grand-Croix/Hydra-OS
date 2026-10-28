import { useLocation } from '@tanstack/react-router';

import { activeTab, type ServerTab, tabHref } from '../hooks/server-tabs';
import { ResponsiveNavTabs } from './responsive-nav-tabs';

interface DetailTabsProps {
  /** The detail page's own URL; each tab lives at `${basePath}/${segment}`. */
  basePath: string;
  tabs: readonly ServerTab[];
}

/** Tab strip for a detail page whose tabs are child routes. */
export function DetailTabs({ basePath, tabs }: DetailTabsProps) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const active = activeTab(pathname, basePath, tabs);
  return (
    <ResponsiveNavTabs
      tabs={tabs.map((tab) => ({ name: tab.name, href: tabHref(basePath, tab) }))}
      activeValue={active ? tabHref(basePath, active) : ''}
    />
  );
}
