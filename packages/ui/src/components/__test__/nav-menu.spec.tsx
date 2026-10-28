import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { NavPinButton, NavRow, NavTab, NavTabList, NavTabPanel, NavTabs } from '../nav-menu';

function renderPin(props: Partial<Parameters<typeof NavPinButton>[0]> = {}) {
  const onToggle = vi.fn();
  render(<NavPinButton pinned={false} active={false} label="Servers" onToggle={onToggle} {...props} />);
  return { button: screen.getByRole('button'), onToggle };
}

describe('NavPinButton', () => {
  it('stays hidden until hover when neither pinned nor active', () => {
    const { button } = renderPin();
    expect(button).toHaveClass('opacity-0');
    expect(button).toHaveAccessibleName('Pin Servers');
  });

  it('is visible and offers unpin when pinned', () => {
    const { button } = renderPin({ pinned: true });
    expect(button).toHaveClass('opacity-100');
    expect(button).toHaveAccessibleName('Unpin Servers');
  });

  it('toggles exactly once per click and keeps the click from the row', () => {
    const rowClick = vi.fn();
    const onToggle = vi.fn();
    render(
      <div onClick={rowClick}>
        <NavPinButton pinned={false} active={false} label="Servers" onToggle={onToggle} />
      </div>,
    );
    const button = screen.getByRole('button');
    fireEvent.mouseDown(button);
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(rowClick).not.toHaveBeenCalled();
  });
});

describe('NavRow', () => {
  it('dims while dragging', () => {
    const { rerender } = render(<NavRow data-testid="row">leaf</NavRow>);
    expect(screen.getByTestId('row')).not.toHaveClass('opacity-40');
    rerender(
      <NavRow data-testid="row" dragging>
        leaf
      </NavRow>,
    );
    expect(screen.getByTestId('row')).toHaveClass('opacity-40');
  });
});

function ControlledTabs() {
  const [value, setValue] = useState('favorites');
  return (
    <NavTabs value={value} onValueChange={setValue}>
      <NavTabList aria-label="Sidebar shortcuts">
        <NavTab value="favorites">Favorites</NavTab>
        <NavTab value="recent">Recent</NavTab>
      </NavTabList>
      <NavTabPanel value="favorites">pinned pages</NavTabPanel>
      <NavTabPanel value="recent">recent pages</NavTabPanel>
    </NavTabs>
  );
}

describe('NavTabs', () => {
  it('shows the panel for the selected tab', () => {
    render(<ControlledTabs />);
    expect(screen.getByRole('tablist')).toHaveAccessibleName('Sidebar shortcuts');
    expect(screen.getByText('pinned pages')).toBeInTheDocument();
    expect(screen.queryByText('recent pages')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Recent' }));
    expect(screen.getByText('recent pages')).toBeInTheDocument();
    expect(screen.queryByText('pinned pages')).not.toBeInTheDocument();
  });
});
