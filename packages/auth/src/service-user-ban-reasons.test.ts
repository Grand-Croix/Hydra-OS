import { describe, expect, it } from 'vitest';

import { SERVICE_USER_ORG_DISABLED_REASON, SERVICE_USER_PLATFORM_DISABLED_REASON } from './service-user-ban-reasons.ts';

describe('service user ban reasons', () => {
  it('keeps the organization reason distinct from the platform reason so enable cannot undo a platform disable', () => {
    expect(SERVICE_USER_ORG_DISABLED_REASON).not.toBe(SERVICE_USER_PLATFORM_DISABLED_REASON);
  });
});
