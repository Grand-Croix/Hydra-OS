import { beforeAll } from 'vitest';
import { publicContractOperationKeys } from '../../src/common/public-openapi-routes';

export function warmPublicOpenApi(): void {
  beforeAll(async () => {
    await publicContractOperationKeys();
  }, 120_000);
}
