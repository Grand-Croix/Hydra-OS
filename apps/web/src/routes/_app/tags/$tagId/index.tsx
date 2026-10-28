import { TAG_OBJECT_TYPES } from '@repo/domain-ui/components/tag-counts';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/tags/$tagId/')({
  loader: async ({ context: { queryClient }, params }) => {
    const response = await queryClient.fetchQuery({
      queryKey: ['tag', params.tagId],
      queryFn: () => tsr.getTag.query({ params: { id: params.tagId } }),
    });
    if (response.status !== 200) throw new Error('Failed to load tag');
    const first = TAG_OBJECT_TYPES.find((type) => (response.body.counts.byObjectType[type] ?? 0) > 0);
    if (first) {
      throw redirect({
        to: '/tags/$tagId/objects/$objectType',
        params: { ...params, objectType: first },
        replace: true,
      });
    }
    throw redirect({ to: '/tags/$tagId/metadata', params, replace: true });
  },
});
