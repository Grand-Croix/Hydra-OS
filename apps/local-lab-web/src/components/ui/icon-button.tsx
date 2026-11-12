import { Button, type ButtonProps } from '@repo/ui/components/button';

import { cn } from './utils';

/** A glyph or terse button: `label` is its accessible name and default tooltip, `title` replaces only the tooltip. */
export function IconButton({
  label,
  title,
  variant = 'ghost',
  className,
  ...props
}: Omit<ButtonProps, 'aria-label' | 'asChild'> & { label: string }) {
  return (
    <Button
      {...props}
      variant={variant}
      aria-label={label}
      title={title ?? label}
      // a disabled button keeps pointer events so its title can still say why it is disabled
      className={cn(
        'h-auto rounded-none px-1 py-0 text-xs font-normal disabled:pointer-events-auto disabled:cursor-not-allowed',
        className,
      )}
    />
  );
}
