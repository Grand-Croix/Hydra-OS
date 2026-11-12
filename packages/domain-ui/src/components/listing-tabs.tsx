import { useLocation } from '@tanstack/react-router';

import { isUrlActive, type NavTab } from '@repo/ui/lib/nav';

import { ResponsiveNavTabs } from './responsive-nav-tabs';

export function activeListingTab(pathname: string, tabs: readonly NavTab[]): NavTab | undefined {
  return tabs
    .filter((tab) => isUrlActive(pathname, tab.url))
    .reduce<NavTab | undefined>((best, tab) => (!best || tab.url.length > best.url.length ? tab : best), undefined);
}

/** Tab strip linking the list pages one sidebar item groups; each page of the group renders the same strip. */
export function ListingTabs({ tabs }: { tabs: readonly NavTab[] }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  return (
    <ResponsiveNavTabs
      tabs={tabs.map((tab) => ({ name: tab.title, href: tab.url }))}
      activeValue={activeListingTab(pathname, tabs)?.url ?? ''}
    />
  );
}
