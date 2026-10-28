import type { BgpSession } from '@repo/api-client';
import { BgpSessionStatusBadge } from '@repo/domain-ui/components/bgp-badges';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { BGP_SESSION_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { DeviceChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/bgp/sessions/$sessionId')({
  staticData: { breadcrumb: (data) => (data as BgpSession)?.name ?? 'Session' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['bgp-session', params.sessionId],
      queryFn: () => tsr.getBgpSession.query({ params: { id: params.sessionId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load BGP session');
    return response.body;
  },
  component: BgpSessionLayout,
});

function BgpSessionLayout() {
  const { sessionId } = Route.useParams();

  const { data, isPending } = tsr.getBgpSession.useQuery({
    queryKey: ['bgp-session', sessionId],
    queryData: { params: { id: sessionId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Session Detail');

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
    return <p className="text-text-muted py-8 text-center">BGP session not found.</p>;
  }

  const session = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={session.name} />}
        description={session.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={session.id} />
            <BgpSessionStatusBadge status={session.status} />
            <DeviceChip summary={session.device} empty={null} />
          </>
        }
        actions={
          <>
            <ButtonLink variant="outline" size="sm" to="/bgp/sessions/$sessionId/edit" params={{ sessionId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink variant="destructive" size="sm" to="/bgp/sessions/$sessionId/delete" params={{ sessionId }}>
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      >
        <DetailTabs basePath={`/bgp/sessions/${sessionId}`} tabs={BGP_SESSION_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
