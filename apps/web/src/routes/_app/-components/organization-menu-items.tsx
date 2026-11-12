import { Building2, Check } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuShortcut } from '@repo/ui/components/dropdown-menu';

// A single digit can only reach the first nine rows, so only those carry a hint.
const MAX_SHORTCUT_ROWS = 9;

interface OrganizationMenuItemsProps {
  organizations: { id: string; name: string }[];
  activeOrgId: string | undefined;
  disabled: boolean;
  onSelect: (orgId: string) => void;
}

export function OrganizationMenuItems({ organizations, activeOrgId, disabled, onSelect }: OrganizationMenuItemsProps) {
  const sorted = organizations.slice().sort((a, b) => a.name.localeCompare(b.name));
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Mounted only while the menu is open. The hint prints ⌘ on every platform, so Meta and Ctrl both count.
  // Clicking the row keeps one path for mouse and keyboard, which also closes the menu.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (disabled || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
      const item = itemRefs.current[Number.parseInt(e.key, 10) - 1];
      if (!item) return;
      // Stops the browser from taking the chord as a tab switch.
      e.preventDefault();
      item.click();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled]);

  return (
    <DropdownMenuGroup className="max-h-72 overflow-y-auto overscroll-contain">
      {sorted.map((org, index) => {
        const isCurrentOrg = org.id === activeOrgId;
        return (
          <DropdownMenuItem
            key={org.id}
            ref={(el) => {
              itemRefs.current[index] = el;
            }}
            className="gap-2 p-2"
            disabled={disabled}
            onClick={() => onSelect(org.id)}
          >
            <div className="flex size-6 items-center justify-center rounded-md border">
              {isCurrentOrg ? <Check className="size-3.5 shrink-0" /> : <Building2 className="size-3.5 shrink-0" />}
            </div>
            <span className={isCurrentOrg ? 'font-medium' : ''}>{org.name}</span>
            {index < MAX_SHORTCUT_ROWS && <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuGroup>
  );
}
