import type { PrefixList, PrefixListListItem } from '@repo/api-client';
import { PrefixListFamilySchema } from '@repo/api-client';
import { nameSummary } from 'src/common/summary-select';
import { PrefixListRulePresenter } from '../prefix-list-rule/prefix-list-rule.presenter';
import type { PrefixListListRow, PrefixListRecord } from './prefix-list.record';

const StoredFamilySchema = PrefixListFamilySchema.nullable().catch(null);

export class PrefixListPresenter {
  static toListItem(row: PrefixListListRow, sessionCount: number): PrefixListListItem {
    return { ...this.fields(row, sessionCount), ruleCount: row._count.rules };
  }

  static toResponse(record: PrefixListRecord, sessionCount: number): PrefixList {
    const data = record.data;
    return {
      ...this.fields(data, sessionCount),
      rules: data.rules.map((rule) => PrefixListRulePresenter.toResponse(rule)),
    };
  }

  private static fields(data: Omit<PrefixListListRow, '_count'>, sessionCount: number) {
    return {
      id: data.id,
      name: data.name,
      description: data.description,
      family: StoredFamilySchema.parse(data.family),
      organizationId: data.organizationId,
      organization: nameSummary(data.organization),
      sessionCount,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
    };
  }
}
