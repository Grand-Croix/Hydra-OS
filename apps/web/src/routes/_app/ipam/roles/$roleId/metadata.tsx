import { MetadataFacts } from '@repo/ui/components/metadata-facts';
import { createFileRoute } from '@tanstack/react-router';
import { tsr } from '~/lib/api';

export const Route = createFileRoute('/_app/ipam/roles/$roleId/metadata')({
  staticData: { breadcrumb: 'Metadata' },
  component: IpamRoleMetadata,
});

function IpamRoleMetadata() {
  const { roleId } = Route.useParams();
  const { data } = tsr.getIpamRole.useQuery({
    queryKey: ['ipam-role', roleId],
    queryData: { params: { id: roleId } },
  });
  if (data?.status !== 200) return null;
  const role = data.body;
  return <MetadataFacts id={role.id} createdAt={role.createdAt} updatedAt={role.updatedAt} />;
}
