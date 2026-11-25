import { createLink } from '@tanstack/react-router';
import { Tag, Undo2, X } from 'lucide-react';
import * as React from 'react';

import { cssColor } from './color-swatch';
import { CHIP_CLASS, ChipAnchor, ChipsAsText } from './link-chip';
import { cn } from './utils';

export interface TagChipProps {
  name: string;
  color?: string | null;
}

// The anchor's own `color` attribute would otherwise swallow the nullable tag color.
type TagChipAnchorProps = TagChipProps & Omit<React.ComponentPropsWithoutRef<'a'>, 'color'>;

const TagChipAnchor = React.forwardRef<HTMLAnchorElement, TagChipAnchorProps>(
  ({ name, color, style, ...props }, ref) => (
    <ChipsAsText enabled={false}>
      <ChipAnchor
        ref={ref}
        icon={Tag}
        label={name}
        className="border-l-4"
        style={{ ...style, borderLeftColor: cssColor(color) }}
        {...props}
      />
    </ChipsAsText>
  ),
);
TagChipAnchor.displayName = 'TagChipAnchor';

/** Link chip for a tag: tag icon, name, and a left bar in the tag color; stays a chip inside summary rows. */
export const TagChip = createLink(TagChipAnchor);

export type TagChipButtonState = 'assigned' | 'added' | 'removed';

export interface TagChipButtonProps {
  name: string;
  color?: string | null;
  /** `removed` renders dashed and faded with an undo icon; the others carry a remove icon. */
  state: TagChipButtonState;
  onClick: () => void;
  disabled?: boolean;
}

/** Toggle chip for a staged tag editor: same look as `TagChip`, but a button instead of a link. */
export function TagChipButton({ name, color, state, onClick, disabled }: TagChipButtonProps) {
  const removed = state === 'removed';
  const Icon = removed ? Undo2 : X;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={removed ? `Undo removing tag ${name}` : `Remove tag ${name}`}
      className={cn(
        CHIP_CLASS,
        'hover:border-primary/40 hover:bg-primary/10 border-l-4 transition-colors disabled:opacity-50',
        removed && 'border-dashed opacity-50',
      )}
      style={{ borderLeftColor: cssColor(color) }}
    >
      <Tag className="text-muted-foreground size-3.5 shrink-0" />
      <span className="truncate" title={name}>
        {name}
      </span>
      <Icon className="text-muted-foreground hover:text-destructive size-3 shrink-0" />
    </button>
  );
}
