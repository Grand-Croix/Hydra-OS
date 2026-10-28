import { cn } from './utils';

// NetBox-sourced colors are bare hex ("9e9e9e"), which CSS rejects without the '#'.
export function cssColor(color: string | null | undefined): string | undefined {
  if (!color) return undefined;
  return color.startsWith('#') ? color : `#${color}`;
}

interface ColorSwatchProps {
  color: string;
  /** Dot only, no hex text. */
  compact?: boolean;
  className?: string;
}

/** Color dot with its hex value, for list cells and summary rows. */
export function ColorSwatch({ color, compact, className }: ColorSwatchProps) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span
        className="border-border-dim inline-block size-3 shrink-0 rounded-full border"
        style={{ backgroundColor: cssColor(color) }}
      />
      {!compact && <span className="font-mono text-xs">{cssColor(color)}</span>}
    </span>
  );
}
