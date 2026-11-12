import type { ReactNode } from 'react';
import { usePermissions } from '~/hooks/use-permissions';

interface PermittedActionProps {
  resource: string;
  action: string;
  children: (pending: boolean) => ReactNode;
}

/** Hides an action once permissions are known to exclude it; while they load it renders, disabled, so it never flashes. */
export function PermittedAction({ resource, action, children }: PermittedActionProps) {
  const { can, isLoading } = usePermissions();
  if (!isLoading && !can(resource, action)) return null;
  return <>{children(isLoading)}</>;
}
