import { cn } from '../utils';
import { useAsciiLogoLines } from './use-ascii-logo-lines';

interface AsciiLogoProps {
  className?: string;
  logoIndex?: number;
}

const LINE_COLORS = [
  'text-text-muted',
  'text-text-dim',
  'text-text-label',
  'text-text-dim',
  'text-text-muted',
  'text-text-dim',
] as const;

function getLineColor(lineIndex: number, totalLines: number): string {
  if (totalLines <= LINE_COLORS.length) {
    const ratio = lineIndex / (totalLines - 1 || 1);
    const colorIndex = Math.round(ratio * (LINE_COLORS.length - 1));
    return LINE_COLORS[colorIndex];
  }
  return LINE_COLORS[lineIndex % LINE_COLORS.length];
}

export function AsciiLogo({ className, logoIndex }: AsciiLogoProps) {
  const lines = useAsciiLogoLines(logoIndex);

  return (
    <pre className={cn('font-ascii overflow-hidden text-[0.5rem] leading-tight whitespace-pre select-none', className)}>
      {lines.map((line, index) => (
        <div key={index} className={getLineColor(index, lines.length)}>
          {line}
        </div>
      ))}
    </pre>
  );
}

export function AsciiLogoCompact({ className, logoIndex }: AsciiLogoProps) {
  const lines = useAsciiLogoLines(logoIndex);

  return (
    <pre
      className={cn('font-ascii overflow-hidden text-[0.45rem] leading-[0.5rem] whitespace-pre select-none', className)}
    >
      {lines.map((line, index) => (
        <div key={index} className={getLineColor(index, lines.length)}>
          {line}
        </div>
      ))}
    </pre>
  );
}
