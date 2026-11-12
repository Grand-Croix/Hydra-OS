import { Button } from '@repo/ui/components/button';
import { ListTree, Table2 } from 'lucide-react';

export type PrefixView = 'table' | 'tree';

/** Header action that flips the prefix list between table and tree; a button, so the listing tabs stay the page's only tab strip. */
export function PrefixViewToggle({ view, onChange }: { view: PrefixView; onChange: (view: PrefixView) => void }) {
  const next: PrefixView = view === 'tree' ? 'table' : 'tree';
  const Icon = next === 'tree' ? ListTree : Table2;
  return (
    <Button variant="outline" onClick={() => onChange(next)}>
      <Icon className="mr-2 h-4 w-4" />
      {next === 'tree' ? 'Tree view' : 'Table view'}
    </Button>
  );
}
