import type { PrefixList } from '@repo/api-client';
import { PrefixListFamilyBadge } from '@repo/domain-ui/components/bgp-badges';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { PREFIX_LIST_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { ArrowLeftRight, ListOrdered, Pencil, Trash2 } from 'lucide-react';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/bgp/prefix-lists/$prefixListId')({
  staticData: { breadcrumb: (data) => (data as PrefixList)?.name ?? 'Prefix List' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['prefix-list', params.prefixListId],
      queryFn: () => tsr.getPrefixList.query({ params: { id: params.prefixListId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load prefix list');
    return response.body;
  },
  component: PrefixListLayout,
});

function PrefixListLayout() {
  const { prefixListId } = Route.useParams();

  const { data, isPending } = tsr.getPrefixList.useQuery({
    queryKey: ['prefix-list', prefixListId],
    queryData: { params: { id: prefixListId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Prefix List Detail');

  if (isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!data || data.status !== 200) {
    return <p className="text-text-muted py-8 text-center">Prefix list not found.</p>;
  }

  const list = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={list.name} />}
        description={list.description}
        meta={list.family && <PrefixListFamilyBadge family={list.family} />}
        facts={
          <>
            <HeaderFact label="Rules" icon={ListOrdered}>
              {list.rules.length}
            </HeaderFact>
            <HeaderFactLink
              to="/bgp/prefix-lists/$prefixListId/sessions"
              params={{ prefixListId }}
              label="Sessions"
              icon={ArrowLeftRight}
            >
              {list.sessionCount}
            </HeaderFactLink>
          </>
        }
        actions={
          <>
            <ButtonLink variant="outline" size="sm" to="/bgp/prefix-lists/$prefixListId/edit" params={{ prefixListId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink
              variant="destructive"
              size="sm"
              to="/bgp/prefix-lists/$prefixListId/delete"
              params={{ prefixListId }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      >
        <DetailTabs basePath={`/bgp/prefix-lists/${prefixListId}`} tabs={PREFIX_LIST_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
