import type { DcimInterface, SetDevicePrimaryIpsRequest } from '@repo/api-client';
import { PrimaryIpsDialog } from '@repo/domain-ui/components/primary-ips-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { tsr } from '~/lib/api';

function primaryIpsQueryKey(deviceId: string) {
  return ['device-primary-ips', deviceId];
}

export function SetPrimaryIpsDialog({
  deviceId,
  interfaces,
  onSaved,
}: {
  deviceId: string;
  interfaces: DcimInterface[];
  /** Pages that show the primary IPs from another read refresh it here. */
  onSaved?: () => void;
}) {
  const queryClient = useQueryClient();
  const { data } = tsr.getDevicePrimaryIps.useQuery({
    queryKey: primaryIpsQueryKey(deviceId),
    queryData: { params: { deviceId } },
  });
  const { mutateAsync } = tsr.setDevicePrimaryIps.useMutation({ meta: { successMessage: 'Primary IPs updated' } });

  const save = async (body: SetDevicePrimaryIpsRequest) => {
    try {
      queryClient.setQueryData(primaryIpsQueryKey(deviceId), await mutateAsync({ params: { deviceId }, body }));
      onSaved?.();
      return true;
    } catch {
      return false;
    }
  };

  return (
    <PrimaryIpsDialog interfaces={interfaces} current={data?.status === 200 ? data.body : undefined} onSave={save} />
  );
}
