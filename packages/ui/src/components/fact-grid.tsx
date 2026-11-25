import { Children, Fragment, isValidElement, type ReactNode } from 'react';

import { cn } from './utils';

function cardCount(children: ReactNode): number {
  return Children.toArray(children).reduce<number>((count, child) => {
    if (isValidElement<{ children?: ReactNode }>(child) && (child.type === Fragment || child.type === FactStack)) {
      return count + cardCount(child.props.children);
    }
    return count + 1;
  }, 0);
}

/**
 * Row of small detail cards: one column on phones, two from `sm`, three from `2xl`.
 * One or two cards stay halves on `2xl` instead of leaving an empty third column; a `FactStack`
 * counts by the cards it holds.
 */
export function FactGrid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid gap-4 sm:grid-cols-2',
        cardCount(children) <= 2 ? '2xl:grid-cols-2' : '2xl:grid-cols-3',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Cards stacked in one `FactGrid` cell below `2xl`; on `2xl` each card takes its own column.
 * Place it as a direct `FactGrid` child: the grid counts the cards inside it.
 */
export function FactStack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4 2xl:contents">{children}</div>;
}
