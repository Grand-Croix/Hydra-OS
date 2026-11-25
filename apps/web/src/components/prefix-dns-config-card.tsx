import { PrefixDnsOverrideCard } from '@repo/domain-ui/components/prefix-dns-override-card';
import { useQueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

export function PrefixDnsConfigCard({ prefixId }: { prefixId: string }) {
  const queryClient = useQueryClient();
  const { data, isPending } = tsr.getPrefixDnsOverride.useQuery({
    queryKey: ['prefix', prefixId, 'dns-override'],
    queryData: { params: { id: prefixId } },
  });
  const updateMutation = tsr.updatePrefixDnsOverride.useMutation({ meta: { successMessage: 'DNS override updated' } });

  return (
    <PrefixDnsOverrideCard
      override={data?.status === 200 ? data.body : null}
      isPending={isPending}
      onSave={async (body) => {
        await updateMutation.mutateAsync({ params: { id: prefixId }, body });
        await queryClient.invalidateQueries({ queryKey: ['prefix', prefixId, 'dns-override'] });
      }}
    />
  );
}
