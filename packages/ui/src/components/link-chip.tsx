import { createLink, type LinkOptions } from '@tanstack/react-router';
import { ArrowUpRight, type LucideIcon } from 'lucide-react';
import * as React from 'react';

import { cn } from './utils';

export const CHIP_CLASS =
  'border-border-dim bg-muted/40 text-foreground/90 inline-flex max-w-full items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium';

const LINK_CHIP_CLASS = `${CHIP_CLASS} group hover:border-primary/40 hover:bg-primary/10 hover:text-primary transition-colors`;

const ICON_CLASS = 'text-muted-foreground group-hover:text-primary size-3.5 shrink-0 transition-colors';

export interface ChipProps {
  icon: LucideIcon;
  label: string;
  /** Trailing detail after the label, e.g. rack position or VRF. */
  secondary?: string;
}

/** Muted, non-navigating chip for an entity whose page does not exist yet. */
export function Chip({ icon: Icon, label, secondary }: ChipProps) {
  return (
    <span className={cn(CHIP_CLASS, 'opacity-60')}>
      <Icon className={ICON_CLASS} />
      <span className="truncate">{label}</span>
      {secondary ? <span className="text-muted-foreground truncate">{secondary}</span> : null}
    </span>
  );
}

export const ChipAnchor = React.forwardRef<HTMLAnchorElement, ChipProps & React.ComponentPropsWithoutRef<'a'>>(
  ({ icon: Icon, label, secondary, className, ...props }, ref) => (
    <a ref={ref} className={className ? cn(LINK_CHIP_CLASS, className) : LINK_CHIP_CLASS} {...props}>
      <Icon className={ICON_CLASS} />
      <span className="truncate">{label}</span>
      {secondary ? <span className="text-muted-foreground truncate">{secondary}</span> : null}
      <ArrowUpRight className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
    </a>
  ),
);
ChipAnchor.displayName = 'ChipAnchor';

/** Chip that acts in place, e.g. opens a side panel, instead of navigating. */
export const ChipButton = React.forwardRef<HTMLButtonElement, ChipProps & React.ComponentPropsWithoutRef<'button'>>(
  ({ icon: Icon, label, secondary, className, ...props }, ref) => (
    <button ref={ref} type="button" className={cn(LINK_CHIP_CLASS, 'cursor-pointer', className)} {...props}>
      <Icon className={ICON_CLASS} />
      <span className="truncate">{label}</span>
      {secondary ? <span className="text-muted-foreground truncate">{secondary}</span> : null}
    </button>
  ),
);
ChipButton.displayName = 'ChipButton';

/** Link chip for a foreign key: icon + label, navigates to the target's detail page. */
export const LinkChip = createLink(ChipAnchor);

export interface EntityKindDef {
  icon: LucideIcon;
  /** `null` while the kind has no detail page; the chip then renders muted and unlinked. */
  route: ((id: string) => LinkOptions) | null;
}

export interface EntityChipProps<K extends string> {
  kind: K;
  id: string;
  label: string;
  secondary?: string;
}

/** Builds an app's `EntityChip` from its kind table: `kind` picks the icon and the detail route. */
export function createEntityChip<K extends string>(kinds: Record<K, EntityKindDef>) {
  return function EntityChip({ kind, id, label, secondary }: EntityChipProps<K>) {
    const { icon, route } = kinds[kind];
    if (!route) return <Chip icon={icon} label={label} secondary={secondary} />;
    return (
      <LinkChip {...route(id)} icon={icon} label={label} secondary={secondary} onClick={(e) => e.stopPropagation()} />
    );
  };
}
