import { ButtonLink, type ButtonLinkProps } from '@repo/ui/components/button-link';
import { usePermissions } from '~/hooks/use-permissions';

interface PermissionButtonLinkProps extends ButtonLinkProps {
  resource: string;
  action: string;
}

/** A `ButtonLink` hidden once permissions are known to exclude `resource:action`; disabled while they load. */
export function PermissionButtonLink({ resource, action, disabled, ...props }: PermissionButtonLinkProps) {
  const { can, isLoading } = usePermissions();
  if (!isLoading && !can(resource, action)) return null;
  return <ButtonLink {...props} disabled={disabled || isLoading} />;
}
