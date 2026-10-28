import { Injectable } from '@nestjs/common';
import type { PrefixList, PrefixListListQuery, PrefixListListResponse } from '@repo/api-client';
import { BgpSessionRecord } from '../bgp-session/bgp-session.record';
import { PrefixListPresenter } from './prefix-list.presenter';
import { CreatePrefixListInput, PrefixListRecord, UpdatePrefixListInput } from './prefix-list.record';

@Injectable()
export class PrefixListService {
  async list(query: PrefixListListQuery): Promise<PrefixListListResponse> {
    const result = await PrefixListRecord.listPaginated(query);
    const sessionCounts = await BgpSessionRecord.countDistinctByPrefixListIds(result.data.map((row) => row.id));
    return {
      ...result,
      data: result.data.map((row) => PrefixListPresenter.toListItem(row, sessionCounts.get(row.id) ?? 0)),
    };
  }

  async findById(id: string): Promise<PrefixList> {
    const [prefixList] = await this.present([await PrefixListRecord.findByIdOrThrow(id)]);
    return prefixList;
  }

  async create(input: CreatePrefixListInput): Promise<PrefixList> {
    return PrefixListPresenter.toResponse(await PrefixListRecord.create(input), 0);
  }

  async update(id: string, input: UpdatePrefixListInput): Promise<PrefixList> {
    const [prefixList] = await this.present([await PrefixListRecord.updateById(id, input)]);
    return prefixList;
  }

  async delete(id: string) {
    await PrefixListRecord.deleteById(id);
  }

  private async present(records: PrefixListRecord[]): Promise<PrefixList[]> {
    const sessionCounts = await BgpSessionRecord.countDistinctByPrefixListIds(records.map((r) => r.data.id));
    return records.map((r) => PrefixListPresenter.toResponse(r, sessionCounts.get(r.data.id) ?? 0));
  }
}
