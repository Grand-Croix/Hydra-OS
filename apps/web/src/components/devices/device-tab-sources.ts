import type { BridgeResponse, Server } from '@repo/api-client';
import { tsr } from '~/lib/api';
import type { DeviceTabSource } from './device-tabs';

export const serverQueryKey = (deviceId: string) => ['server', deviceId] as const;
export const bridgeQueryKey = (bridgeId: string) => ['bridge', bridgeId] as const;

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

export const BRIDGE_TAB_SOURCE: DeviceTabSource<BridgeResponse> = {
  kind: 'bridge',
  label: 'Bridge',
  useItem: (bridgeId) => {
    const { data, isPending } = tsr.getBridgeById.useQuery({
      queryKey: bridgeQueryKey(bridgeId),
      queryData: { params: { bridgeId } },
    });
    return { item: data?.status === 200 ? data.body : null, isPending };
  },
};
