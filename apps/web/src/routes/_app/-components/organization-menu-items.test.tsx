import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@repo/ui/components/dropdown-menu';

import { OrganizationMenuItems } from './organization-menu-items';

const orgs = [
  { id: 'org-demand', name: 'Demand Org' },
  { id: 'org-brokkr', name: 'Brokkr Org' },
];

function renderOpenMenu({ disabled = false, organizations = orgs } = {}) {
  const onSelect = vi.fn();
  render(
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger>Organization and account menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <OrganizationMenuItems
          organizations={organizations}
          activeOrgId="org-brokkr"
          disabled={disabled}
          onSelect={onSelect}
        />
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  return onSelect;
}

describe('OrganizationMenuItems', () => {
  it('prints the ⌘n hint on each row in name order', () => {
    renderOpenMenu();

    const rows = screen.getAllByRole('menuitem');
    expect(rows.map((row) => row.textContent)).toEqual(['Brokkr Org⌘1', 'Demand Org⌘2']);
  });

  it('switches to the hinted organization on Meta+2 and closes the menu, like a click on that row', async () => {
    const onSelect = renderOpenMenu();

    const event = fireEvent.keyDown(screen.getByRole('menu'), { key: '2', metaKey: true });

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('org-demand');
    // fireEvent returns false when the handler called preventDefault, which keeps the browser from switching tabs.
    expect(event).toBe(false);
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('takes Ctrl+1 as the same chord', () => {
    const onSelect = renderOpenMenu();

    fireEvent.keyDown(screen.getByRole('menu'), { key: '1', ctrlKey: true });

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('org-brokkr');
  });

  it('ignores a bare digit, a shifted chord and a digit past the last row', () => {
    const onSelect = renderOpenMenu();
    const menu = screen.getByRole('menu');

    fireEvent.keyDown(menu, { key: '2' });
    fireEvent.keyDown(menu, { key: '2', metaKey: true, shiftKey: true });
    fireEvent.keyDown(menu, { key: '3', metaKey: true });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('ignores the chord while a switch is in flight', () => {
    const onSelect = renderOpenMenu({ disabled: true });

    fireEvent.keyDown(screen.getByRole('menu'), { key: '2', metaKey: true });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('prints a hint only on the nine rows a single digit can reach', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `org-${i}`, name: `Org ${String(i).padStart(2, '0')}` }));
    renderOpenMenu({ organizations: many });

    const rows = screen.getAllByRole('menuitem');
    expect(rows[8].textContent).toBe('Org 08⌘9');
    expect(rows[9].textContent).toBe('Org 09');
  });
});
