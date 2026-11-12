import * as React from 'react';

interface PageHeaderProps {
  /** Heading element for the title; pass `h2` inside a shell that already renders the page `h1`. */
  as?: 'h1' | 'h2' | 'h3';
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Badges, chips and `Key: value` facts; laid out as one wrapping row. Never the record id. */
  meta?: React.ReactNode;
  /** Detail pages only: the tag editor, on its own line under `meta`. */
  tags?: React.ReactNode;
  actions?: React.ReactNode;
  /** Rendered under the title row, typically the page's tab strip. */
  children?: React.ReactNode;
}

export function PageHeader({ as: Heading = 'h1', title, description, meta, tags, actions, children }: PageHeaderProps) {
  return (
    <div className="space-y-4 font-mono">
      <div className="flex items-start justify-between gap-8">
        <div className="min-w-0 space-y-2">
          <Heading className="text-accent text-2xl font-medium">{title}</Heading>
          {description && <p className="text-text-muted text-sm">{description}</p>}
          {meta && <div className="text-text-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">{meta}</div>}
          {tags}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
