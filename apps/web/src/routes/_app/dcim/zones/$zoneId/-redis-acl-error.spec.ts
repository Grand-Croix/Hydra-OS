import { describe, expect, it } from 'vitest';

import { REDIS_ACL_MANAGEMENT_DISABLED_ERROR } from '@repo/api-client';

import { isRedisAclManagementDisabled } from './-redis-acl-error';

describe('isRedisAclManagementDisabled', () => {
  it('recognises the feature-off 503 by its error code', () => {
    expect(
      isRedisAclManagementDisabled({
        status: 503,
        body: {
          statusCode: 503,
          message: 'Redis ACL management is not enabled on this hub',
          error: REDIS_ACL_MANAGEMENT_DISABLED_ERROR,
        },
      }),
    ).toBe(true);
  });

  it('treats a database-outage 503 as transient, so the rotate control is not hidden during an outage', () => {
    expect(
      isRedisAclManagementDisabled({
        status: 503,
        body: { statusCode: 503, message: 'Service temporarily unavailable' },
      }),
    ).toBe(false);
  });

  it('ignores the code on any status other than 503', () => {
    expect(isRedisAclManagementDisabled({ status: 500, body: { error: REDIS_ACL_MANAGEMENT_DISABLED_ERROR } })).toBe(
      false,
    );
    expect(isRedisAclManagementDisabled(null)).toBe(false);
  });
});
