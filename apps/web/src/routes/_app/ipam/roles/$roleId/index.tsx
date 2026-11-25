import { SummaryRow } from '@repo/ui/components/detail-section';
import { FactGrid } from '@repo/ui/components/fact-grid';
import { createFileRoute } from '@tanstack/react-router';
import { BarChart3 } from 'lucide-react';
import { entityIcon } from '~/components/entity-chip';
import { FactCard } from '~/components/fact-card';
import { tsr } from '~/lib/api';

const RoleIcon = entityIcon('ipamRole');

export const Route = createFileRoute('/_app/ipam/roles/$roleId/')({
  component: IpamRoleOverview,
});

function IpamRoleOverview() {
  const { roleId } = Route.useParams();
  const { data } = tsr.getIpamRole.useQuery({
    queryKey: ['ipam-role', roleId],
    queryData: { params: { id: roleId } },
  });
  if (data?.status !== 200) return null;
  const role = data.body;

  return (
    <FactGrid>
      <FactCard icon={RoleIcon} title="Role" description="The label prefixes and ranges carry.">
        <SummaryRow label="Name">{role.name}</SummaryRow>
        <SummaryRow label="Slug">
          <span className="font-mono">{role.slug}</span>
        </SummaryRow>
        <SummaryRow label="Weight">{role.weight}</SummaryRow>
        <SummaryRow label="Description">{role.description}</SummaryRow>
      </FactCard>
      <FactCard icon={BarChart3} title="Contents" description="Records of your organization with this role.">
        <SummaryRow label="Prefixes">{role.prefixCount}</SummaryRow>
        <SummaryRow label="IP ranges">{role.ipRangeCount}</SummaryRow>
      </FactCard>
    </FactGrid>
  );
}
