import { Clipboard, ClipboardCheck } from 'lucide-react';

import { useCopyToClipboard } from '../hooks/use-copy-to-clipboard';
import { cn } from './utils';

interface CopyButtonProps {
  value: string;
  title?: string;
  className?: string;
}

// icon-only copy control, for placing next to text that is itself a link
export function CopyButton({ value, title = 'Copy', className }: CopyButtonProps) {
  const { copied, copy } = useCopyToClipboard();

  return (
    <button
      type="button"
      onClick={() => copy(value)}
      title={title}
      aria-label={copied ? 'Copied' : title}
      className={cn('text-muted-foreground hover:text-foreground shrink-0', className)}
    >
      {copied ? <ClipboardCheck className="h-3.5 w-3.5 text-emerald-500" /> : <Clipboard className="h-3.5 w-3.5" />}
    </button>
  );
}
