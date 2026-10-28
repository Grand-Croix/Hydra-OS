import { Info, Loader2, Search, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

import { Input } from './input';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from './utils';

interface TableToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  /** Listed in the info tooltip so users know what the search box matches. */
  searchableFields?: string[];
  isFetching?: boolean;
  /** Sits right of the search box: the `FilterBuilder` first, then page-specific controls. */
  children?: ReactNode;
}

/** The row above every listing table: search box (focus with `/`) on the left, filter pills beside it. */
export function TableToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search...',
  searchLabel = 'Search',
  searchableFields,
  isFetching = false,
  children,
}: TableToolbarProps) {
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const isEditing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;

      if (e.key === '/' && !isEditing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
      }

      if (e.key === 'Escape' && document.activeElement === searchRef.current) {
        searchRef.current?.blur();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const hasSearchableFields = searchableFields && searchableFields.length > 0;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 md:flex-nowrap md:gap-4">
      <div className="relative w-full shrink-0 md:w-auto">
        {isFetching ? (
          <Loader2 className="text-muted-foreground absolute top-1/2 left-2 z-10 h-4 w-4 -translate-y-1/2 animate-spin" />
        ) : (
          <Search className="text-muted-foreground absolute top-1/2 left-2 z-10 h-4 w-4 -translate-y-1/2" />
        )}
        <Input
          ref={searchRef}
          type="text"
          placeholder={searchPlaceholder}
          aria-label={searchLabel}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className={cn('h-10 w-full pl-8 md:w-[150px] lg:w-[300px]', hasSearchableFields ? 'pr-14' : 'pr-8')}
        />
        <div className="absolute top-1/2 right-2 z-10 flex -translate-y-1/2 items-center gap-1.5">
          {hasSearchableFields && (
            <Tooltip>
              <TooltipTrigger>
                <Info className="text-muted-foreground hover:text-text-primary h-3.5 w-3.5" />
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start" className="font-sans">
                <p className="mb-1 font-medium">Search by:</p>
                <ul className="list-inside list-disc space-y-0.5">
                  {searchableFields.map((field) => (
                    <li key={field}>{field}</li>
                  ))}
                </ul>
              </TooltipContent>
            </Tooltip>
          )}
          {search ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              className="text-muted-foreground hover:text-text-primary cursor-pointer"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="border-border bg-bg-primary text-text-dim pointer-events-none rounded border px-1.5 py-0.5 font-mono text-[10px]">
              /
            </kbd>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
