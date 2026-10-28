import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { IpRangeTable } from '~/components/ip-ranges/ip-range-table';

const IpRangeIcon = entityIcon('ipRange');

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/ip-ranges')({
  staticData: { breadcrumb: 'IP ranges' },
  component: PrefixIpRanges,
});

function PrefixIpRanges() {
  const { prefixId } = Route.useParams();
  return (
    <IpRangeTable
      name="prefix-ip-ranges"
      filter={{ prefixId }}
      hide="prefix"
      emptyMessage="No IP ranges in this prefix"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <IpRangeIcon className="h-5 w-5" />
            IP ranges
          </CardTitle>
          <CardDescription>Address pools carved out of this prefix.</CardDescription>
        </CardHeader>
      }
    />
  );
}
