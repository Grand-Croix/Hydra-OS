import { ChevronDown, RefreshCw } from 'lucide-react';
import { useState } from 'react';

import type { CommissioningScanProgress } from '@repo/api-client';

import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardHeader, CardTitle } from '@repo/ui/components/card';
import { Checkbox } from '@repo/ui/components/checkbox';
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@repo/ui/components/command';
import { Input } from '@repo/ui/components/input';
import { Popover, PopoverContent, PopoverTrigger } from '@repo/ui/components/popover';
import { cn } from '@repo/ui/utils';

import { summarizeSubnets, type ScanRun, type ScanSummary } from './model';
import { ScanProgress } from './scan-progress';

export function SubnetMultiSelect({
  id,
  subnets,
  selected,
  onToggle,
}: {
  id: string;
  subnets: string[];
  selected: string[];
  onToggle: (subnet: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label="Select subnets to scan"
          className={cn(
            'group flex h-10 w-full items-center justify-between gap-x-1 px-3 py-2 font-mono text-xs',
            'bg-bg-primary text-text-primary',
            'border-text-muted border-t border-r-0 border-b border-l-0',
            'focus:border-accent focus:outline-none',
            'disabled:cursor-not-allowed disabled:opacity-50',
            'relative cursor-pointer',
          )}
        >
          <span className={cn('truncate text-left', selected.length === 0 && 'text-text-dim')}>
            {subnets.length === 0
              ? 'No management subnets'
              : selected.length === 0
                ? 'No subnets selected'
                : summarizeSubnets(selected)}
          </span>
          <ChevronDown className="text-text-muted h-4 w-4 shrink-0" />
          <span className="border-text-muted group-focus:border-accent pointer-events-none absolute -top-px -left-px h-2 w-2 border-t border-l group-disabled:opacity-50" />
          <span className="border-text-muted group-focus:border-accent pointer-events-none absolute -top-px -right-px h-2 w-2 border-t border-r group-disabled:opacity-50" />
          <span className="border-text-muted group-focus:border-accent pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b border-l group-disabled:opacity-50" />
          <span className="border-text-muted group-focus:border-accent pointer-events-none absolute -right-px -bottom-px h-2 w-2 border-r border-b group-disabled:opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--anchor-width)] p-0" align="start">
        <Command>
          <CommandList>
            <CommandEmpty>No management subnets.</CommandEmpty>
            <CommandGroup>
              {subnets.map((subnet) => (
                <CommandItem
                  key={subnet}
                  value={subnet}
                  onSelect={() => onToggle(subnet)}
                  className="gap-2 font-mono text-xs"
                >
                  <Checkbox checked={selected.includes(subnet)} tabIndex={-1} className="pointer-events-none" />
                  {subnet}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function ScanPanel({
  managementSubnets,
  scanSubnets,
  onToggleSubnet,
  onScan,
  scanDisabledReason,
  scanInProgress,
  customSubnet,
  onCustomSubnetChange,
  onAddSubnet,
  addPending,
  run,
  progress,
  summary,
  scanError,
  hasScannedRows,
  onRescanSubnet,
  onAbandon,
}: {
  managementSubnets: string[];
  scanSubnets: string[];
  onToggleSubnet: (subnet: string) => void;
  onScan: () => void;
  scanDisabledReason: string | undefined;
  scanInProgress: boolean;
  customSubnet: string;
  onCustomSubnetChange: (value: string) => void;
  onAddSubnet: (() => void) | undefined;
  addPending: boolean;
  run: ScanRun | null;
  progress: CommissioningScanProgress | null;
  summary: ScanSummary | null;
  scanError: string | null;
  hasScannedRows: boolean;
  onRescanSubnet: (subnet: string) => void;
  onAbandon: () => void;
}) {
  const scanDisabled = scanInProgress || scanDisabledReason !== undefined;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <CardTitle>Scan management subnets</CardTitle>
        <Button
          variant="outline"
          size="sm"
          onClick={onScan}
          disabled={scanDisabled}
          title={scanDisabledReason}
          aria-label="Rescan the selected management subnets"
        >
          <RefreshCw className={cn('mr-2 h-4 w-4', scanInProgress && 'animate-spin')} />
          Rescan
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-[240px] flex-1 flex-col gap-1.5">
            <label htmlFor="commission-scan-target" className="text-sm font-medium">
              Scan subnets
            </label>
            <SubnetMultiSelect
              id="commission-scan-target"
              subnets={managementSubnets}
              selected={scanSubnets}
              onToggle={onToggleSubnet}
            />
          </div>
          <Button
            variant="outline"
            onClick={onScan}
            disabled={scanDisabled}
            title={scanDisabledReason}
            aria-label="Scan the selected management subnets"
          >
            Scan
          </Button>
        </div>

        {onAddSubnet !== undefined && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-[220px] flex-1 flex-col gap-1.5">
              <label htmlFor="commission-add-subnet" className="text-sm font-medium">
                Add a management subnet
              </label>
              <Input
                id="commission-add-subnet"
                placeholder="e.g. 10.99.1.0/24"
                value={customSubnet}
                onChange={(e) => onCustomSubnetChange(e.target.value)}
              />
            </div>
            <Button variant="secondary" onClick={onAddSubnet} disabled={addPending || customSubnet.trim() === ''}>
              Add management subnet
            </Button>
          </div>
        )}

        <ScanProgress
          run={run}
          progress={progress}
          summary={summary}
          scanError={scanError}
          hasScannedRows={hasScannedRows}
          onRescanSubnet={onRescanSubnet}
          onAbandon={onAbandon}
        />
      </CardContent>
    </Card>
  );
}
