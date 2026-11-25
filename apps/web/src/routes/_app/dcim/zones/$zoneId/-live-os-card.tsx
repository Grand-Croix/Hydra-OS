import { LiveOsCard, ZONE_LIVE_OS_COPY, zoneLiveOsSetting } from '@repo/domain-ui/components/live-os-card';
import { useQueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

export function ZoneLiveOsCard({ zoneId }: { zoneId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ['zone', zoneId, 'live-os'];
  const { data, isPending } = tsr.getZoneLiveOs.useQuery({ queryKey, queryData: { params: { zoneId } } });
  const updateMutation = tsr.updateZoneLiveOs.useMutation({ meta: { successMessage: 'Live OS updated' } });

  return (
    <LiveOsCard
      {...ZONE_LIVE_OS_COPY}
      setting={zoneLiveOsSetting(data?.status === 200 ? data.body : undefined)}
      isPending={isPending}
      onSave={async (liveOs) => {
        await updateMutation.mutateAsync({ params: { zoneId }, body: { liveOs } });
        await queryClient.invalidateQueries({ queryKey });
      }}
    />
  );
}
