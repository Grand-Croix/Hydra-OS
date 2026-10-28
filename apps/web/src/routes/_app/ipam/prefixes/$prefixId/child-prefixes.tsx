import { CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { createFileRoute } from '@tanstack/react-router';
import { entityIcon } from '~/components/entity-chip';
import { PrefixTable } from '~/components/prefixes/prefix-table';

const PrefixIcon = entityIcon('prefix');

export const Route = createFileRoute('/_app/ipam/prefixes/$prefixId/child-prefixes')({
  staticData: { breadcrumb: 'Child prefixes' },
  component: PrefixChildren,
});

function PrefixChildren() {
  const { prefixId } = Route.useParams();
  return (
    <PrefixTable
      name="prefix-child-prefixes"
      filter={{ withinPrefixId: prefixId }}
      emptyMessage="No prefixes inside this one"
      header={
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <PrefixIcon className="h-5 w-5" />
            Child prefixes
          </CardTitle>
          <CardDescription>Every prefix inside this network, in the same VRF.</CardDescription>
        </CardHeader>
      }
    />
  );
}
