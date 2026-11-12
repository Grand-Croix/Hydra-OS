import type { ReactNode } from 'react';

import { IconButton } from '@/components/ui/icon-button';

export function MacRow({
  label,
  hint,
  mac,
  onMac,
  onRand,
  children,
}: {
  label: string;
  hint: string;
  mac: string;
  onMac: (v: string) => void;
  onRand: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
      <span className="text-text-muted w-16" title={hint}>
        {label}
      </span>
      <input
        aria-label={`${label} MAC`}
        value={mac}
        onChange={(e) => onMac(e.target.value)}
        className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-36 rounded border px-1.5 py-1 font-mono outline-none"
      />
      <IconButton label={`Randomize ${label} MAC`} onClick={onRand} className="text-text-dim hover:text-text-primary">
        🎲
      </IconButton>
      {children}
    </div>
  );
}
