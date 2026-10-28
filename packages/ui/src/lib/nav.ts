import type { ComponentType } from 'react';
import { useCallback, useEffect, useMemo } from 'react';

import { useStoredUrls } from '../hooks/use-stored-urls';

export type NavIcon = ComponentType<{ className?: string }>;

export interface NavLeaf {
  title: string;
  url: string;
  icon: NavIcon;
  external?: boolean;
  /** Open in a named popup window (re-focused on later clicks) instead of navigating. */
  popup?: boolean;
  /** Reachable but kept out of the standing list; the sidebar shows it only while it is active. */
  hidden?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavLeaf[];
}

interface NavSectionBase {
  title: string;
  icon: NavIcon;
  /** Rendered as a flat list pinned to the sidebar's bottom instead of an accordion. */
  footer?: boolean;
}

export interface NavFlatSection extends NavSectionBase {
  items: NavLeaf[];
}

export interface NavGroupedSection extends NavSectionBase {
  groups: NavGroup[];
}

export type NavSection = NavFlatSection | NavGroupedSection;

export interface FlatLeaf extends NavLeaf {
  sectionTitle: string | null;
}

export function hasGroups(section: NavSection): section is NavGroupedSection {
  return 'groups' in section;
}

export function sectionLeaves(section: NavSection): NavLeaf[] {
  return hasGroups(section) ? section.groups.flatMap((group) => group.items) : section.items;
}

export function isLeafActive(pathname: string, url: string): boolean {
  if (url === '/') return pathname === '/';
  return pathname === url || pathname.startsWith(url + '/');
}

function isProtocolRelative(to: string): boolean {
  return to.startsWith('//') || to.startsWith('/\\');
}

export function safeExternalHref(to: string): string | undefined {
  if (/^https?:\/\//i.test(to)) return to;
  return to.startsWith('/') && !isProtocolRelative(to) ? to : undefined;
}

export function safeInternalPath(to: string): string | undefined {
  return to.startsWith('/') && !isProtocolRelative(to) ? to : undefined;
}

/** Every leaf, hidden ones included, labelled "Section" or "Section · Group". */
export function getAllLeaves(sections: NavSection[]): FlatLeaf[] {
  return sections.flatMap((section) =>
    hasGroups(section)
      ? section.groups.flatMap((group) =>
          group.items.map((leaf) => ({ ...leaf, sectionTitle: `${section.title} · ${group.title}` })),
        )
      : section.items.map((leaf) => ({ ...leaf, sectionTitle: section.title })),
  );
}

export function getVisibleLeaves(sections: NavSection[]): FlatLeaf[] {
  return getAllLeaves(sections).filter((leaf) => !leaf.hidden);
}

/** Leaves for stored urls, in order, skipping urls the nav no longer has. */
export function resolveLeaves(sections: NavSection[], urls: string[]): FlatLeaf[] {
  const all = getAllLeaves(sections);
  return urls.flatMap((url) => all.filter((leaf) => leaf.url === url).slice(0, 1));
}

function sharedSegmentCount(a: string, b: string): number {
  const as = a.split('/').filter(Boolean);
  const bs = b.split('/').filter(Boolean);
  let n = 0;
  while (n < as.length && n < bs.length && as[n] === bs[n]) n++;
  return n;
}

export function getSectionForPathname(sections: NavSection[], pathname: string): NavSection | null {
  let exact: { section: NavSection; length: number } | null = null;
  let prefix: { section: NavSection; segments: number } | null = null;
  for (const section of sections) {
    for (const leaf of getAllLeaves([section])) {
      if (isLeafActive(pathname, leaf.url) && leaf.url.length > (exact?.length ?? -1)) {
        exact = { section, length: leaf.url.length };
      }
      const segments = sharedSegmentCount(pathname, leaf.url);
      if (segments > 0 && segments > (prefix?.segments ?? 0)) {
        prefix = { section, segments };
      }
    }
  }
  return exact?.section ?? prefix?.section ?? null;
}

const RECENT_LIMIT = 8;

/** Most recently visited nav leaves, current page first. */
export function useRecentLeaves(sections: NavSection[], pathname: string, storageKey: string): FlatLeaf[] {
  const [recentUrls, setRecentUrls] = useStoredUrls(storageKey);

  useEffect(() => {
    const current = getAllLeaves(sections)
      .filter((leaf) => isLeafActive(pathname, leaf.url))
      .sort((a, b) => b.url.length - a.url.length)[0];
    if (!current) return;
    setRecentUrls((prev) =>
      prev[0] === current.url
        ? prev
        : [current.url, ...prev.filter((url) => url !== current.url)].slice(0, RECENT_LIMIT),
    );
  }, [sections, pathname, setRecentUrls]);

  return useMemo(() => resolveLeaves(sections, recentUrls), [recentUrls, sections]);
}

export function usePinnedLeaves(storageKey: string): {
  pinnedUrls: string[];
  isPinned: (url: string) => boolean;
  togglePin: (url: string) => void;
  reorderPin: (fromUrl: string, toUrl: string, position: 'above' | 'below') => void;
} {
  const [pinnedUrls, setPinnedUrls] = useStoredUrls(storageKey);

  const togglePin = useCallback(
    (url: string) => {
      setPinnedUrls((prev) => (prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]));
    },
    [setPinnedUrls],
  );

  const reorderPin = useCallback(
    (fromUrl: string, toUrl: string, position: 'above' | 'below') => {
      setPinnedUrls((prev) => {
        const fromIdx = prev.indexOf(fromUrl);
        const toIdx = prev.indexOf(toUrl);
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
        const targetIdx = toIdx + (position === 'below' ? 1 : 0);
        const insertIdx = fromIdx < targetIdx ? targetIdx - 1 : targetIdx;
        if (insertIdx === fromIdx) return prev;
        const next = prev.slice();
        const [moved] = next.splice(fromIdx, 1);
        next.splice(insertIdx, 0, moved!);
        return next;
      });
    },
    [setPinnedUrls],
  );

  const isPinned = useCallback((url: string) => pinnedUrls.includes(url), [pinnedUrls]);

  return { pinnedUrls, isPinned, togglePin, reorderPin };
}
