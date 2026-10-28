import type { IpamChangelogQuery } from '@repo/api-client';
import { ChangelogCard } from '@repo/domain-ui/components/changelog-card';
import { usePagination } from '@repo/domain-ui/hooks/use-pagination';
import { keepPreviousData } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

interface ChangelogTabProps {
  tableName: NonNullable<IpamChangelogQuery['tableName']>;
  pk: string;
  /** Names the record in the card copy, e.g. "prefix". */
  subject: string;
}

export function ChangelogTab({ tableName, pk, subject }: ChangelogTabProps) {
  const pagination = usePagination({ defaultPageSize: 20 });
  const { page, pageSize } = pagination;
  const { data, isPending } = tsr.listIpamChangelog.useQuery({
    queryKey: ['ipam-changelog', tableName, pk, page, pageSize],
    queryData: { query: { tableName, pk, page, pageSize } },
    placeholderData: keepPreviousData,
    // An edit elsewhere on the page must show up when the tab opens.
    staleTime: 0,
  });
  const body = data?.status === 200 ? data.body : undefined;
  return (
    <ChangelogCard
      subject={subject}
      rows={body?.data ?? []}
      meta={body?.meta}
      isPending={isPending}
      pagination={pagination}
    />
  );
}
