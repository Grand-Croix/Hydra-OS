import * as React from 'react';

import { Separator } from './separator';

/** Titled block for a detail sheet or summary card: rule, icon + uppercase label, then rows. */
export function DetailSection({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <Separator className="bg-border-dim" />
      <div>
        <div className="mb-1 flex items-center gap-2">
          <Icon className="text-text-muted h-3.5 w-3.5" />
          <h4 className="text-text-muted text-xs font-medium tracking-wider uppercase">{title}</h4>
        </div>
        {children}
      </div>
    </>
  );
}

/** Label on the left, value on the right; `nullFallback` shows when children is null, undefined or empty. */
export function SummaryRow({
  label,
  children,
  nullFallback = '—',
}: {
  label: string;
  children: React.ReactNode;
  nullFallback?: string;
}) {
  const empty = children == null || children === '';
  return (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-text-muted text-sm">{label}</span>
      <span className="text-sm font-medium">
        {empty ? <span className="text-text-muted">{nullFallback}</span> : children}
      </span>
    </div>
  );
}
