import type { TagWithCounts } from '@repo/api-client';
import { ResponsiveNavTabs } from '@repo/domain-ui/components/responsive-nav-tabs';
import { TAG_OBJECT_TYPES, TAG_OBJECT_TYPE_LABELS } from '@repo/domain-ui/components/tag-counts';
import { Badge } from '@repo/ui/components/badge';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { HeaderFact } from '@repo/ui/components/header-fact';
import { PageHeader } from '@repo/ui/components/page-header';
import { Skeleton } from '@repo/ui/components/skeleton';
import { TypewriterText } from '@repo/ui/components/typewriter-text';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';
import { Outlet, createFileRoute, useLocation } from '@tanstack/react-router';
import { Code, Palette, Pencil, Tag, Trash2 } from 'lucide-react';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/tags/$tagId')({
  staticData: { breadcrumb: (data) => (data as TagWithCounts)?.name ?? 'Tag' },
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['tag', params.tagId],
      queryFn: () => tsr.getTag.query({ params: { id: params.tagId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load tag');
    return response.body;
  },
  component: TagLayout,
});

function TagLayout() {
  const { tagId } = Route.useParams();
  const pathname = useLocation({ select: (location) => location.pathname });

  const { data, isPending } = tsr.getTag.useQuery({
    queryKey: ['tag', tagId],
    queryData: { params: { id: tagId } },
  });

  useDocumentTitle(data?.status === 200 ? data.body.name : 'Tag Detail');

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
    return <p className="text-text-muted py-8 text-center">Tag not found.</p>;
  }

  const tag = data.body;
  const isGlobal = tag.organizationId === null;

  const basePath = `/tags/${tagId}`;
  const tabs = [
    ...TAG_OBJECT_TYPES.flatMap((type) => {
      const count = tag.counts.byObjectType[type] ?? 0;
      return count > 0
        ? [
            {
              name: `${TAG_OBJECT_TYPE_LABELS[type].plural} ${count.toLocaleString()}`,
              href: `${basePath}/objects/${type}`,
            },
          ]
        : [];
    }),
    { name: 'Metadata', href: `${basePath}/metadata` },
  ];
  const active = tabs.find((t) => pathname.startsWith(t.href))?.href ?? '';

  return (
    <div className="space-y-6">
      <PageHeader
        variant="detail"
        title={<TypewriterText text={tag.name} />}
        description={tag.description}
        meta={<Badge variant="outline">{isGlobal ? 'Global' : 'Organization'}</Badge>}
        facts={
          <>
            <HeaderFact label="Assigned" icon={Tag}>
              {tag.counts.total.toLocaleString()}
            </HeaderFact>
            <HeaderFact label="Color" icon={Palette}>
              {tag.color && <ColorSwatch color={tag.color} />}
            </HeaderFact>
            <HeaderFact label="Slug" icon={Code}>
              {tag.slug}
            </HeaderFact>
          </>
        }
        actions={
          !isGlobal && (
            <>
              <PermissionButtonLink
                resource="tag"
                action="update"
                variant="outline"
                size="sm"
                to="/tags/$tagId/edit"
                params={{ tagId }}
              >
                <Pencil className="mr-2 h-4 w-4" />
                Edit
              </PermissionButtonLink>
              <PermissionButtonLink
                resource="tag"
                action="delete"
                variant="destructive"
                size="sm"
                to="/tags/$tagId/delete"
                params={{ tagId }}
              >
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </PermissionButtonLink>
            </>
          )
        }
      >
        <ResponsiveNavTabs tabs={tabs} activeValue={active} />
      </PageHeader>
      <Outlet />
    </div>
  );
}
