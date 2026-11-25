import type { Provider } from '@repo/api-client';
import { DetailTabs } from '@repo/domain-ui/components/detail-tabs';
import { PROVIDER_TABS } from '@repo/domain-ui/hooks/catalog-tabs';
import { ButtonLink } from '@repo/ui/components/button-link';
import { HeaderFact, HeaderFactLink } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Code, Pencil, Spline, Trash2, Waypoints } from 'lucide-react';
import { OperatorOnly } from '~/components/operator-only';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/circuits/providers/$providerId')({
  staticData: { breadcrumb: (data) => (data as Provider)?.name ?? 'Provider' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['provider', params.providerId],
      queryFn: () => tsr.getProvider.query({ params: { id: params.providerId } }),
    });
    if (response.status === 404) return null;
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

  const provider = data?.status === 200 ? data.body : null;

  useDocumentTitle(provider?.name ?? 'Provider Detail');

  return (
    <div className="space-y-6">
      {isPending && <Skeleton className="h-8 w-48" />}
      {!isPending && !provider && <p className="text-text-muted py-8 text-center">Provider not found.</p>}
      {provider && (
        <PageHeader
          variant="detail"
          title={<TypewriterText text={provider.name} />}
          description={provider.description}
          facts={
            <>
              <HeaderFactLink
                to="/circuits/providers/$providerId/circuits"
                params={{ providerId }}
                label="Circuits"
                icon={Spline}
              >
                {provider.circuitCount}
              </HeaderFactLink>
              <HeaderFactLink
                to="/circuits/providers/$providerId/networks"
                params={{ providerId }}
                label="Networks"
                icon={Waypoints}
              >
                {provider.networkCount}
              </HeaderFactLink>
              <HeaderFact label="Slug" icon={Code}>
                {provider.slug}
              </HeaderFact>
            </>
          }
          actions={
            <OperatorOnly>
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
            </OperatorOnly>
          }
        >
          <DetailTabs basePath={basePath} tabs={PROVIDER_TABS} />
        </PageHeader>
      )}
      {/* Stays mounted in every state: children own their not-found UI, and a remount refetches the shared query. */}
      <Outlet />
    </div>
  );
}
