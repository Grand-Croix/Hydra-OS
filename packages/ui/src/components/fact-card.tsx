import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './card';
import { cn } from './utils';

/** Detail-page card under an icon title, with an optional description and header action (a ghost Edit). */
export function FactCard({
  icon: Icon,
  title,
  description,
  action,
  size = 'sm',
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  /** `sm` sits side by side with its siblings; `md` is the full-size card title. */
  size?: 'sm' | 'md';
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className={action ? 'flex flex-row items-center justify-between space-y-0' : undefined}>
        <CardTitle className={cn('flex items-center gap-2', size === 'sm' && 'text-sm')}>
          <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} />
          {title}
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
