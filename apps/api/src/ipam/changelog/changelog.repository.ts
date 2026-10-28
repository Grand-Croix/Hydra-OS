import { Injectable } from '@nestjs/common';
import { IpamChangelogQuery } from '@repo/api-client';
import type { Changelog, Prisma } from '@repo/database';
import { paginateQuery } from '@repo/database/pagination';
import { changelogPaginationConfig } from '@repo/device-domain';
import { changelogActorName, IPAM_CHANGELOG_TABLES, presentChangelogRows } from '@repo/utils';
import { PrismaClient } from 'src/prisma/prisma.client';

// Catalog rows a tenant can edit but no tenant owns: admin writes to them carry no organization.
const GLOBAL_TABLES = ['IpamPrefixVlanRole', 'VlanGroup'];

@Injectable()
export class IpamChangelogRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listIpamChangelog(query: IpamChangelogQuery, organizationId: string) {
    const where: Prisma.ChangelogWhereInput = {
      tableName: query.tableName ?? { in: [...IPAM_CHANGELOG_TABLES] },
      ...(query.pk ? { pk: query.pk } : {}),
      OR: [{ organizationId }, { organizationId: null, tableName: { in: GLOBAL_TABLES } }],
    };
    const page = await paginateQuery<Changelog>(this.prisma.changelog, query, changelogPaginationConfig, { where });
    const actorIds = [...new Set(page.data.flatMap((row) => (row.actorId ? [row.actorId] : [])))];
    const users = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const actors = new Map(users.map((user) => [user.id, { id: user.id, name: changelogActorName(user) }]));
    return { ...page, data: presentChangelogRows(page.data, actors) };
  }
}
