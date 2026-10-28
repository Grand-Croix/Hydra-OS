import type { PrefixListRule } from '@repo/api-client';
import type { z } from 'zod';
import type { PrefixListRulePersistenceSchema } from './prefix-list-rule.record';

export class PrefixListRulePresenter {
  static toResponse(data: z.infer<typeof PrefixListRulePersistenceSchema>): PrefixListRule {
    return {
      id: data.id,
      action: data.action,
      prefix: data.prefix,
      ge: data.ge,
      le: data.le,
      sequence: data.sequence,
      prefixListId: data.prefixListId,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
