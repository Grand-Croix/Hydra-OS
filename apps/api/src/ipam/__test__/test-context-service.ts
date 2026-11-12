import { ContextService } from 'src/common/context/context.service';

export const ORG_ID = '11111111-1111-1111-1111-111111111111';

export class TestContextService extends ContextService {
  override requirePermission(): undefined {
    return undefined;
  }
  override get organizationId(): string {
    return ORG_ID;
  }
}
