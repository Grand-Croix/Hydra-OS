import type { TagWithCounts } from '@repo/api-client';
import { ColorSwatch } from '@repo/ui/components/color-swatch';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info } from 'lucide-react';

import { countEntries } from '@repo/domain-ui/components/tag-counts';
import { definePanel } from '@repo/ui/components/entity-panel';
import { entityIcon } from '~/components/entity-chip';
import { PermissionButtonLink } from '~/components/permission-button-link';
import { tsr } from '~/lib/api';

function useTag(id: string) {
  const { data, isPending } = tsr.getTag.useQuery({
    queryKey: ['tag', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const tagPanel = definePanel<TagWithCounts>(entityIcon('tag'), {
  useItem: useTag,
  title: (tag) => tag.name,
  status: (tag) => (tag.color ? <ColorSwatch color={tag.color} compact /> : null),
  counts: (tag) => countEntries(tag.counts),
  sections: (tag) => (
    <>
      <DetailSection icon={Info} title="Tag">
        <SummaryRow label="Slug">{tag.slug}</SummaryRow>
        <SummaryRow label="Color">{tag.color ? <ColorSwatch color={tag.color} /> : null}</SummaryRow>
        <SummaryRow label="Description">{tag.description}</SummaryRow>
        <SummaryRow label="Scope">{tag.organizationId === null ? 'Global' : 'Organization'}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(tag.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(tag.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  // Global tags are read-only to tenants; the repository 404s any customer write on them.
  actions: (tag) =>
    tag.organizationId === null ? null : (
      <PermissionButtonLink
        resource="tag"
        action="update"
        variant="outline"
        to="/tags/$tagId/edit"
        params={{ tagId: tag.id }}
      >
        Edit
      </PermissionButtonLink>
    ),
  fullPage: (tag) => linkOptions({ to: '/tags/$tagId', params: { tagId: tag.id } }),
});
