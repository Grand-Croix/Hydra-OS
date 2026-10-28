import { Injectable } from '@nestjs/common';
import { PrefixListRulePresenter } from './prefix-list-rule.presenter';
import { CreatePrefixListRuleInput, PrefixListRuleRecord, UpdatePrefixListRuleInput } from './prefix-list-rule.record';

@Injectable()
export class PrefixListRuleService {
  async create(input: CreatePrefixListRuleInput) {
    const record = await PrefixListRuleRecord.create(input);
    return PrefixListRulePresenter.toResponse(record.data);
  }

  async update(id: string, input: UpdatePrefixListRuleInput) {
    const record = await PrefixListRuleRecord.updateById(id, input);
    return PrefixListRulePresenter.toResponse(record.data);
  }

  async delete(id: string) {
    await PrefixListRuleRecord.deleteById(id);
  }
}
