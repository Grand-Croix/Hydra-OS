import { ForbiddenException } from '@nestjs/common';
import { AuthType } from 'src/auth/identity-context';
import type { ContextService, PermissionIntentHandle } from 'src/common/context/context.service';

export const SERVICE_USER_SESSION_REQUIRED_MESSAGE =
  'Managing service users requires a browser session and cannot be performed with an API key';

export function requireServiceUserManageSession(contextService: ContextService): PermissionIntentHandle | undefined {
  const apiKey = contextService.requireIdentity.authType === AuthType.ApiKey;
  const denied = apiKey || !contextService.hasPermission('service-user', 'manage');
  const handle = contextService.pushIntent('service-user', 'manage', denied);
  if (apiKey) {
    throw new ForbiddenException(SERVICE_USER_SESSION_REQUIRED_MESSAGE);
  }
  if (denied) {
    throw new ForbiddenException('You do not have permission to perform this action');
  }
  return handle;
}
