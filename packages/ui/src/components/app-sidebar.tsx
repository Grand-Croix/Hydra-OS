import { Link, useLocation } from '@tanstack/react-router';
import { Bookmark, History } from 'lucide-react';
import { type ComponentType, type DragEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';

import {
  type FlatLeaf,
  type NavLeaf,
  type NavSection,
  getSectionForPathname,
  hasGroups,
  isLeafActive,
  resolveLeaves,
  safeExternalHref,
  sectionLeaves,
  usePinnedLeaves,
  useRecentLeaves,
} from '../lib/nav';
import { AnimatedSidebarLogo } from './logos/animated-sidebar-logo';
import { Logo } from './logos/logo';
import {
  NavAccordion,
  NavDragHandle,
  NavDropIndicator,
  NavEmptyHint,
  NavPinButton,
  NavRow,
  NavSectionLabel,
  NavTab,
  NavTabList,
  NavTabPanel,
  NavTabs,
  navPrimaryLinkClassName,
  navRowClassName,
} from './nav-menu';
import { Sidebar, SidebarRail } from './sidebar';
import { cn } from './utils';

const FAVORITES_TITLE = 'Favorites';

export interface LeafLinkProps {
  leaf: NavLeaf;
  active: boolean;
  className: string;
  children: ReactNode;
}

export interface AppSidebarProps {
  sections: NavSection[];
  dashboard?: NavLeaf;
  pinnedStorageKey: string;
  recentStorageKey: string;
  /** Override for apps whose leaves need more than a router link (popups, plugin routes). */
  LeafLink?: ComponentType<LeafLinkProps>;
}

export function AppSidebar({
  sections,
  dashboard,
  pinnedStorageKey,
  recentStorageKey,
  LeafLink = DefaultLeafLink,
}: AppSidebarProps) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const routeSectionTitle = useMemo(
    () => getSectionForPathname(sections, pathname)?.title ?? null,
    [sections, pathname],
  );
  const footerSections = sections.filter((section) => section.footer);
  const accordionSections = sections.filter((section) => !section.footer);

  const [openTitles, setOpenTitles] = useState<ReadonlySet<string>>(
    () => new Set(routeSectionTitle ? [routeSectionTitle] : []),
  );
  useEffect(() => {
    if (!routeSectionTitle) return;
    setOpenTitles((prev) => (prev.has(routeSectionTitle) ? prev : new Set(prev).add(routeSectionTitle)));
  }, [routeSectionTitle]);

  const toggle = (title: string) =>
    setOpenTitles((prev) => {
      const next = new Set(prev);
      if (!next.delete(title)) next.add(title);
      return next;
    });

  const { pinnedUrls, isPinned, togglePin, reorderPin } = usePinnedLeaves(pinnedStorageKey);
  const pinnedLeaves = useMemo(() => resolveLeaves(sections, pinnedUrls), [pinnedUrls, sections]);
  const recentLeaves = useRecentLeaves(sections, pathname, recentStorageKey);

  const rowProps: RowProps = { pathname, isPinned, onTogglePin: togglePin, LeafLink };

  const renderLeaves = (leaves: NavLeaf[], className: string) => (
    <ul className="flex flex-col">
      {leaves
        .filter((leaf) => !leaf.hidden || isLeafActive(pathname, leaf.url))
        .map((leaf) => (
          <LeafRow key={leaf.url} leaf={leaf} className={className} {...rowProps} />
        ))}
    </ul>
  );

  const dashboardActive = dashboard ? isLeafActive(pathname, dashboard.url) : false;

  return (
    <Sidebar collapsible="offcanvas">
      <div className="bg-sidebar border-sidebar-border flex h-16 shrink-0 items-center justify-center overflow-hidden border-b px-2">
        <span data-slot="nav-logo-retro" className="contents">
          <AnimatedSidebarLogo />
        </span>
        <Logo data-slot="nav-logo-modern" className="hidden h-12 w-auto" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {dashboard && (
          <Link
            to={dashboard.url}
            data-active={dashboardActive || undefined}
            aria-current={dashboardActive ? 'page' : undefined}
            className={navPrimaryLinkClassName}
          >
            <dashboard.icon className="size-4 shrink-0" />
            {dashboard.title}
          </Link>
        )}

        <NavAccordion
          icon={Bookmark}
          title={FAVORITES_TITLE}
          open={openTitles.has(FAVORITES_TITLE)}
          onToggle={() => toggle(FAVORITES_TITLE)}
        >
          <Favorites pinned={pinnedLeaves} recent={recentLeaves} onReorderPin={reorderPin} {...rowProps} />
        </NavAccordion>

        {accordionSections.map((section) => (
          <NavAccordion
            key={section.title}
            icon={section.icon}
            title={section.title}
            open={openTitles.has(section.title)}
            onToggle={() => toggle(section.title)}
          >
            {hasGroups(section)
              ? section.groups.map((group) => (
                  <div key={group.title}>
                    <NavSectionLabel>{group.title}</NavSectionLabel>
                    {renderLeaves(group.items, 'pl-10')}
                  </div>
                ))
              : renderLeaves(section.items, 'pl-10')}
          </NavAccordion>
        ))}
      </div>

      {footerSections.map((section) => (
        <nav key={section.title} aria-label={section.title} className="border-sidebar-border shrink-0 border-t pb-1">
          <NavSectionLabel>{section.title}</NavSectionLabel>
          {renderLeaves(sectionLeaves(section), 'pl-4')}
        </nav>
      ))}
      <SidebarRail />
    </Sidebar>
  );
}

interface RowProps {
  pathname: string;
  isPinned: (url: string) => boolean;
  onTogglePin: (url: string) => void;
  LeafLink: ComponentType<LeafLinkProps>;
}

type ReorderPin = (fromUrl: string, toUrl: string, position: 'above' | 'below') => void;

function Favorites({
  pinned,
  recent,
  onReorderPin,
  ...rowProps
}: RowProps & { pinned: FlatLeaf[]; recent: FlatLeaf[]; onReorderPin: ReorderPin }) {
  const [tab, setTab] = useState('pinned');

  return (
    <NavTabs value={tab} onValueChange={setTab}>
      <NavTabList>
        <NavTab value="pinned">Pinned</NavTab>
        <NavTab value="recent">Recent</NavTab>
      </NavTabList>
      <NavTabPanel value="pinned">
        <PinnedList leaves={pinned} onReorderPin={onReorderPin} {...rowProps} />
      </NavTabPanel>
      <NavTabPanel value="recent">
        {recent.length === 0 ? (
          <NavEmptyHint>Pages you visit show up here</NavEmptyHint>
        ) : (
          <ul className="flex flex-col">
            {recent.map((leaf) => (
              <LeafRow
                key={leaf.url}
                leaf={leaf}
                className="pl-6"
                leading={<History className="text-text-dim size-3.5 shrink-0" />}
                {...rowProps}
              />
            ))}
          </ul>
        )}
      </NavTabPanel>
    </NavTabs>
  );
}

type DropTarget = { url: string; position: 'above' | 'below' };

function PinnedList({
  leaves,
  onReorderPin,
  ...rowProps
}: RowProps & { leaves: FlatLeaf[]; onReorderPin: ReorderPin }) {
  const [draggingUrl, setDraggingUrl] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  const handleDragStart = useCallback((e: DragEvent, url: string) => {
    setDraggingUrl(url);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', url);
  }, []);

  const handleDragOver = useCallback(
    (e: DragEvent, url: string) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (!draggingUrl || url === draggingUrl) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
      setDropTarget((prev) => (prev?.url === url && prev.position === position ? prev : { url, position }));
    },
    [draggingUrl],
  );

  const handleDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      if (draggingUrl && dropTarget && draggingUrl !== dropTarget.url)
        onReorderPin(draggingUrl, dropTarget.url, dropTarget.position);
      setDraggingUrl(null);
      setDropTarget(null);
    },
    [draggingUrl, dropTarget, onReorderPin],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingUrl(null);
    setDropTarget(null);
  }, []);

  if (leaves.length === 0) return <NavEmptyHint>Pin a page to add it here</NavEmptyHint>;

  return (
    <ul className="flex flex-col">
      {leaves.map((leaf) => (
        <LeafRow
          key={leaf.url}
          leaf={leaf}
          className="pl-10"
          drag={{
            dragging: draggingUrl === leaf.url,
            dropPosition:
              dropTarget?.url === leaf.url && draggingUrl && draggingUrl !== leaf.url ? dropTarget.position : null,
            onDragStart: handleDragStart,
            onDragOver: handleDragOver,
            onDrop: handleDrop,
            onDragEnd: handleDragEnd,
          }}
          {...rowProps}
        />
      ))}
    </ul>
  );
}

interface DragState {
  dragging: boolean;
  dropPosition: 'above' | 'below' | null;
  onDragStart: (e: DragEvent, url: string) => void;
  onDragOver: (e: DragEvent, url: string) => void;
  onDrop: (e: DragEvent) => void;
  onDragEnd: () => void;
}

function LeafRow({
  leaf,
  pathname,
  isPinned,
  onTogglePin,
  LeafLink,
  className,
  leading,
  drag,
}: RowProps & { leaf: NavLeaf; className: string; leading?: ReactNode; drag?: DragState }) {
  const active = isLeafActive(pathname, leaf.url);

  return (
    <NavRow
      dragging={drag?.dragging}
      draggable={drag !== undefined}
      onDragStart={drag && ((e) => drag.onDragStart(e, leaf.url))}
      onDragOver={drag && ((e) => drag.onDragOver(e, leaf.url))}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
    >
      {drag?.dropPosition && <NavDropIndicator position={drag.dropPosition} />}
      {drag && <NavDragHandle />}
      <LeafLink leaf={leaf} active={active} className={cn(navRowClassName, className)}>
        {leading}
        <span className="truncate">{leaf.title}</span>
      </LeafLink>
      <NavPinButton
        pinned={isPinned(leaf.url)}
        active={active}
        label={leaf.title}
        onToggle={() => onTogglePin(leaf.url)}
      />
    </NavRow>
  );
}

/** Router link for internal leaves, new-tab anchor for external ones. */
export function DefaultLeafLink({ leaf, active, className, children }: LeafLinkProps) {
  if (leaf.external) {
    return (
      <a
        href={safeExternalHref(leaf.url)}
        target="_blank"
        rel="noopener noreferrer"
        data-slot="nav-leaf"
        className={className}
      >
        {children}
      </a>
    );
  }
  return (
    <Link
      to={leaf.url}
      draggable={false}
      data-active={active || undefined}
      aria-current={active ? 'page' : undefined}
      data-slot="nav-leaf"
      className={className}
    >
      {children}
    </Link>
  );
}
