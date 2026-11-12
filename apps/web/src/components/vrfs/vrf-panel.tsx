import type { Vrf } from '@repo/api-client';
import { TagChips } from '@repo/domain-ui/components/tag-chips';
import { Badge } from '@repo/ui/components/badge';
import { ButtonLink } from '@repo/ui/components/button-link';
import { DetailSection, SummaryRow } from '@repo/ui/components/detail-section';
import { definePanel } from '@repo/ui/components/entity-panel';
import { linkOptions } from '@tanstack/react-router';
import { Info, Tag } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { PermittedAction } from '~/components/permitted-action';
import { SummaryChip } from '~/components/summary-chips';
import { useVrf } from './use-vrf';

export const vrfPanel = definePanel<Vrf>(entityIcon('vrf'), {
  useItem: useVrf,
  title: (vrf) => vrf.name,
  status: (vrf) => vrf.rd && <Badge variant="outline">RD {vrf.rd}</Badge>,
  counts: (vrf) => [
    { label: 'Prefixes', value: vrf.prefixCount },
    { label: 'VLANs', value: vrf.vlanCount },
    { label: 'IPs', value: vrf.ipAddressCount },
    { label: 'IP ranges', value: vrf.ipRangeCount },
  ],
  sections: (vrf) => (
    <>
      <DetailSection icon={Info} title="VRF">
        <SummaryRow label="Route distinguisher">{vrf.rd}</SummaryRow>
        <SummaryRow label="Zone">
          <SummaryChip kind="zone" summary={vrf.zone} />
        </SummaryRow>
        <SummaryRow label="Description">{vrf.description}</SummaryRow>
      </DetailSection>
      <DetailSection icon={Tag} title="Tags">
        <TagChips tags={vrf.tags} />
      </DetailSection>
    </>
  ),
  actions: (vrf) => (
    <PermittedAction resource="ipam" action="update">
      {(pending) => (
        <ButtonLink disabled={pending} variant="outline" to="/ipam/vrfs/$vrfId/edit" params={{ vrfId: vrf.id }}>
          Edit
        </ButtonLink>
      )}
    </PermittedAction>
  ),
  fullPage: (vrf) => linkOptions({ to: '/ipam/vrfs/$vrfId', params: { vrfId: vrf.id } }),
});
