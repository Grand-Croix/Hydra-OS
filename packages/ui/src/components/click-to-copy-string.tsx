import { Clipboard, ClipboardCheck } from 'lucide-react';

import { useCopyToClipboard } from '../hooks/use-copy-to-clipboard';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './tooltip';
import { cn } from './utils';

interface ClickToCopyStringProps {
  value: string;
  displayValue?: string;
  className?: string;
  truncate?: boolean;
  maxWidth?: string;
  showIcon?: boolean;
  iconPosition?: 'left' | 'right';
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left';
}

export function ClickToCopyString({
  value,
  displayValue,
  className,
  truncate = false,
  maxWidth = '300px',
  showIcon = true,
  iconPosition = 'right',
  tooltipSide = 'left',
}: ClickToCopyStringProps) {
  const { copied, copy } = useCopyToClipboard();

  const shownText = displayValue ?? value;
  const needsTooltip = truncate || !!displayValue;

  const icon = showIcon && (
    <div className="opacity-0 transition-opacity group-hover:opacity-100">
      {copied ? (
        <ClipboardCheck className="h-4 w-4 text-emerald-500" />
      ) : (
        <Clipboard className="text-muted-foreground h-4 w-4" />
      )}
    </div>
  );

  const content = (
    <div className={cn('group flex cursor-pointer items-center gap-2', className)} onClick={() => copy(value)}>
      {iconPosition === 'left' && icon}
      <span className={cn('font-mono text-sm', truncate && 'truncate')} style={truncate ? { maxWidth } : undefined}>
        {shownText}
      </span>
      {iconPosition === 'right' && icon}
    </div>
  );

  if (needsTooltip) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>{content}</TooltipTrigger>
          <TooltipContent side={tooltipSide} className="break-all">
            {value}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return content;
}
