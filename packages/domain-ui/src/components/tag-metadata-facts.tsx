import type { Tag } from '@repo/api-client';
import { MetadataFacts } from '@repo/ui/components/metadata-facts';

type TagMetadata = Pick<Tag, 'id' | 'createdAt' | 'updatedAt' | 'organizationId'>;

export function TagMetadataFacts({ tag }: { tag: TagMetadata }) {
  return (
    <MetadataFacts
      id={tag.id}
      createdAt={tag.createdAt}
      updatedAt={tag.updatedAt}
      related={[{ label: 'Organization', id: tag.organizationId }]}
    />
  );
}
