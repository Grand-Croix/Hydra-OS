import { Check, Tag, X } from 'lucide-react';
import * as React from 'react';

import { Button } from './button';
import { cssColor } from './color-swatch';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from './command';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { cn } from './utils';

export interface TagFilterOption {
  id: string;
  name: string;
  color?: string | null;
  /** Objects carrying the tag in the current list, shown as "(38,785)". */
  count?: number;
}

export interface TagFilterProps {
  options: TagFilterOption[];
  selected: string[];
  onChange: (selected: string[]) => void;
}

/** Toolbar multi-select for tag filters. Every selected tag must be present on a row (AND). */
export function TagFilter({ options, selected, onChange }: TagFilterProps) {
  const [open, setOpen] = React.useState(false);

  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="h-10" aria-label="Filter by tag">
          <Tag />
          Tags
          {selected.length > 0 && (
            <span className="bg-accent text-primary-foreground rounded-sm px-1.5 font-mono text-[10px]">
              {selected.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          <CommandInput placeholder="Search tags..." />
          <CommandList>
            <CommandEmpty>No tags</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const checked = selected.includes(option.id);
                return (
                  <CommandItem key={option.id} value={option.name} onSelect={() => toggle(option.id)} className="gap-2">
                    <Check className={cn('size-4 shrink-0', checked ? 'opacity-100' : 'opacity-0')} />
                    <span
                      className="border-border-dim size-2.5 shrink-0 rounded-full border"
                      style={{ backgroundColor: cssColor(option.color) }}
                    />
                    <span className="truncate">{option.name}</span>
                    {option.count !== undefined && (
                      <span className="text-text-muted ml-auto text-xs">{option.count.toLocaleString()}</span>
                    )}
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="border-border text-text-muted hover:text-text-primary flex w-full items-center gap-2 border-t px-3 py-2 font-mono text-xs"
            >
              <X className="size-3" />
              Clear tags
            </button>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
