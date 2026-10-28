import { TagObjectTypeSchema } from '@repo/api-client';
import { TAG_OBJECT_TYPE_KINDS, TAG_OBJECT_TYPE_LABELS } from '@repo/domain-ui/components/tag-counts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { TaggedObjectsTable } from '../-tagged-objects-table';

export const Route = createFileRoute('/_app/tags/$tagId/objects/$objectType')({
  params: {
    parse: ({ objectType, ...rest }) => {
      const parsed = TagObjectTypeSchema.safeParse(objectType);
      if (!parsed.success) throw notFound();
      return { ...rest, objectType: parsed.data };
    },
    stringify: (params) => params,
  },
  component: TaggedObjectsTab,
});

function TaggedObjectsTab() {
  const { tagId, objectType } = Route.useParams();
  const Icon = entityIcon(TAG_OBJECT_TYPE_KINDS[objectType]);
  const label = TAG_OBJECT_TYPE_LABELS[objectType];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="h-5 w-5" />
          {label.plural}
        </CardTitle>
        <CardDescription>{label.plural} carrying this tag.</CardDescription>
      </CardHeader>
      <CardContent>
        <TaggedObjectsTable key={objectType} tagId={tagId} objectType={objectType} />
      </CardContent>
    </Card>
  );
}
