import type { PrefixList } from '@repo/api-client';
import { PrefixListFamilyBadge, PrefixListRuleActionBadge } from '@repo/domain-ui/components/bgp-badges';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { formatShortDateTime } from '@repo/utils';
import { linkOptions } from '@tanstack/react-router';
import { Clock, Info, ListChecks } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';
import { tsr } from '~/lib/api';

function usePrefixList(id: string) {
  const { data, isPending } = tsr.getPrefixList.useQuery({
    queryKey: ['prefix-list', id],
    queryData: { params: { id } },
  });
  return { item: data?.status === 200 ? data.body : null, isPending };
}

export const prefixListPanel = definePanel<PrefixList>(entityIcon('prefixList'), {
  useItem: usePrefixList,
  title: (list) => list.name,
  status: (list) => (list.family ? <PrefixListFamilyBadge family={list.family} /> : null),
  counts: (list) => [
    { label: 'Rules', value: list.rules.length },
    { label: 'Sessions', value: list.sessionCount },
  ],
  sections: (list) => (
    <>
      <DetailSection icon={Info} title="Prefix list">
        <SummaryRow label="Description">{list.description}</SummaryRow>
        <SummaryRow label="Organization">
          <SummaryChip kind="organization" summary={list.organization} />
        </SummaryRow>
      </DetailSection>
      {list.rules.length > 0 && (
        <DetailSection icon={ListChecks} title="Rules">
          {list.rules.map((rule) => (
            <SummaryRow key={rule.id} label={`Seq ${rule.sequence}`}>
              <span className="flex items-center gap-2">
                <PrefixListRuleActionBadge action={rule.action} />
                {rule.prefix ?? 'any'}
              </span>
            </SummaryRow>
          ))}
        </DetailSection>
      )}
      <DetailSection icon={Clock} title="Timestamps">
        <SummaryRow label="Created">{formatShortDateTime(list.createdAt)}</SummaryRow>
        <SummaryRow label="Updated">{formatShortDateTime(list.updatedAt)}</SummaryRow>
      </DetailSection>
    </>
  ),
  actions: (list) => (
    <ButtonLink variant="outline" to="/bgp/prefix-lists/$prefixListId/edit" params={{ prefixListId: list.id }}>
      Edit
    </ButtonLink>
  ),
  fullPage: (list) => linkOptions({ to: '/bgp/prefix-lists/$prefixListId', params: { prefixListId: list.id } }),
});
