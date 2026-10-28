import { Injectable } from '@nestjs/common';
import { Asn, AsnListQuery, CreateAsnRequest, UpdateAsnRequest } from '@repo/api-client';
import type { PaginatedResult } from '@repo/database/pagination';
import { changelogSnapshot } from '@repo/utils';
import { IpamChangelogWriter } from 'src/ipam/changelog/changelog.writer';
import { BgpSessionRecord } from '../bgp-session/bgp-session.record';
import { AsnPresenter } from './asn.presenter';
import { AsnRecord } from './asn.record';

const snapshot = (record: AsnRecord) => changelogSnapshot(record.data, ['organization']);

@Injectable()
export class AsnService {
  constructor(private readonly changelog: IpamChangelogWriter) {}

  async list(query: AsnListQuery): Promise<PaginatedResult<Asn>> {
    const page = await AsnRecord.listPaginated(query);
    return { ...page, data: await this.present(page.data) };
  }

  async findById(id: string): Promise<Asn> {
    return this.presentOne(await AsnRecord.findByIdOrThrow(id));
  }

  async create(input: CreateAsnRequest): Promise<Asn> {
    const created = await AsnRecord.create({ asn: input.asn, description: input.description });
    await this.changelog.record('Asn', created.data.id, null, snapshot(created));
    return this.presentOne(created);
  }

  async update(id: string, input: UpdateAsnRequest): Promise<Asn> {
    const before = await AsnRecord.findByIdOrThrow(id);
    const updated = await AsnRecord.updateById(id, input);
    await this.changelog.record('Asn', id, snapshot(before), snapshot(updated));
    return this.presentOne(updated);
  }

  async delete(id: string) {
    const before = await AsnRecord.findByIdOrThrow(id);
    await AsnRecord.deleteById(id);
    await this.changelog.record('Asn', id, snapshot(before), null);
  }

  private async presentOne(record: AsnRecord): Promise<Asn> {
    const [asn] = await this.present([record]);
    return asn;
  }

  private async present(records: AsnRecord[]): Promise<Asn[]> {
    const sessionCounts = await BgpSessionRecord.countDistinctByAsnIds(records.map((record) => record.data.id));
    return records.map((record) => AsnPresenter.toResponse(record, sessionCounts.get(record.data.id) ?? 0));
  }
}
