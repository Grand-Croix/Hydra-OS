import type { Server, ZoneControllerResponse } from '@repo/api-client';
import { tsr } from '~/lib/api';
import type { DeviceTabSource } from './device-tabs';

export const serverQueryKey = (deviceId: string) => ['server', deviceId] as const;
export const zctrlQueryKey = (zctrlId: string) => ['zctrl', zctrlId] as const;

export const SERVER_TAB_SOURCE: DeviceTabSource<Server> = {
  kind: 'server',
  label: 'Server',
  useItem: (deviceId) => {
    const { data, isPending } = tsr.getServerById.useQuery({
      queryKey: serverQueryKey(deviceId),
      queryData: { params: { deviceId } },
    });
    return { item: data?.status === 200 ? data.body : null, isPending };
  },
};

// `kind` stays `bridge`: it is the chip kind the stored Bridge device role maps to.
export const ZCTRL_TAB_SOURCE: DeviceTabSource<ZoneControllerResponse> = {
  kind: 'bridge',
  label: 'Zone Controller',
  useItem: (zctrlId) => {
    const { data, isPending } = tsr.getZctrlById.useQuery({
      queryKey: zctrlQueryKey(zctrlId),
      queryData: { params: { zctrlId } },
    });
    return { item: data?.status === 200 ? data.body : null, isPending };
  },
};
