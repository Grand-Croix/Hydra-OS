import type { NavView } from '@hydrahost/plugin-sdk';
import type { ReactNode } from 'react';

import { Button } from '@repo/ui/components/button';

import { NAV_VIEWS, NAV_VIEW_LABELS } from '~/lib/nav-view';

export function NavViewSwitch({ view, onChange }: { view: NavView; onChange(view: NavView): void }): ReactNode {
  return (
    <div role="group" aria-label="Navigation view" className="flex items-center">
      {NAV_VIEWS.map((option) => (
        <Button
          key={option}
          type="button"
          variant={view === option ? 'outline' : 'ghost'}
          size="sm"
          aria-pressed={view === option}
          onClick={() => onChange(option)}
        >
          {NAV_VIEW_LABELS[option]}
        </Button>
      ))}
    </div>
  );
}
