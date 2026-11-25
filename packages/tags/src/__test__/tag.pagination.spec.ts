import { TagObjectType } from '@repo/database';
import { resolveQueryFilters, withListFilterRejection } from '@repo/database/pagination';
import { describe, expect, it } from 'vitest';
import { OBJECT_TYPE_PILL, tagsPaginationConfig } from '../tag.pagination';

const strictly = (filters: string) =>
  withListFilterRejection(
    (issues) => {
      throw new Error(issues.join('; '));
    },
    () => resolveQueryFilters(filters, tagsPaginationConfig),
  );

describe('tagsPaginationConfig under strict list filters', () => {
  it.each(Object.values(TagObjectType))('accepts objectType:eq:%s and leaves it to the list', (type) => {
    expect(strictly(`objectType:eq:${type}`)).toEqual([]);
    expect(OBJECT_TYPE_PILL.values(`objectType:eq:${type}`)).toEqual([type]);
  });

  it('compiles the organization pill', () => {
    expect(strictly('organization:eq:Acme')).toEqual([{ field: 'organization', operator: 'eq', value: 'Acme' }]);
  });

  it('refuses an object type that is not one', () => {
    expect(() => strictly('objectType:eq:QA_BOGUS')).toThrow('Invalid value "QA_BOGUS" for "objectType"');
  });
});
