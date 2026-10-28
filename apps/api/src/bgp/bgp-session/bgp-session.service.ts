import { Injectable } from '@nestjs/common';
import type { BgpSessionListQuery, BgpSessionListResponse } from '@repo/api-client';
import { BgpSessionPresenter } from './bgp-session.presenter';
import { BgpSessionRecord, CreateBgpSessionInput, UpdateBgpSessionInput } from './bgp-session.record';

@Injectable()
export class BgpSessionService {
  async list(query: BgpSessionListQuery): Promise<BgpSessionListResponse> {
    const result = await BgpSessionRecord.listPaginated(query);
    return {
      ...result,
      data: result.data.map((r) => BgpSessionPresenter.toResponse(r)),
    };
  }

  async findById(id: string) {
    const record = await BgpSessionRecord.findByIdOrThrow(id);
    return BgpSessionPresenter.toResponse(record);
  }

  async create(input: CreateBgpSessionInput) {
    const record = await BgpSessionRecord.create(input);
    return BgpSessionPresenter.toResponse(record);
  }

  async update(id: string, input: UpdateBgpSessionInput) {
    const record = await BgpSessionRecord.updateById(id, input);
    return BgpSessionPresenter.toResponse(record);
  }

  async delete(id: string) {
    await BgpSessionRecord.deleteById(id);
  }
}
