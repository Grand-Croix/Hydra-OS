import type { Provider } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { PROVIDER_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { ClickToCopyString } from '@repo/ui/components/click-to-copy-string';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Pencil, Trash2 } from 'lucide-react';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/circuits/providers/$providerId')({
  staticData: { breadcrumb: (data) => (data as Provider)?.name ?? 'Provider' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['provider', params.providerId],
      queryFn: () => tsr.getProvider.query({ params: { id: params.providerId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load provider');
    return response.body;
  },
  component: ProviderLayout,
});

function ProviderLayout() {
  const { providerId } = Route.useParams();
  const basePath = `/circuits/providers/${providerId}`;

  const { data, isPending } = tsr.getProvider.useQuery({
    queryKey: ['provider', providerId],
    queryData: { params: { id: providerId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Provider Detail');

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
    return <p className="text-text-muted py-8 text-center">Provider not found.</p>;
  }

  const provider = data.body;

  return (
    <div className="space-y-6">
      <PageHeader
        title={<TypewriterText text={provider.name} />}
        description={provider.description ?? undefined}
        meta={
          <>
            <ClickToCopyString value={provider.id} />
            <Badge variant="secondary">Circuits {provider.circuitCount}</Badge>
            <Badge variant="secondary">Networks {provider.networkCount}</Badge>
            <span>Slug: {provider.slug}</span>
          </>
        }
        actions={
          <>
            <ButtonLink variant="outline" size="sm" to="/circuits/providers/$providerId/edit" params={{ providerId }}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </ButtonLink>
            <ButtonLink
              variant="destructive"
              size="sm"
              to="/circuits/providers/$providerId/delete"
              params={{ providerId }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </ButtonLink>
          </>
        }
      >
        <DetailTabs basePath={basePath} tabs={PROVIDER_TABS} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
