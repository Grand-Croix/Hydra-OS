import type { PaginationMeta } from '../../ui/table.js';
import type { CliApiClient } from '../client.js';

export interface ZoneControllerListItem {
  id: string;
  name: string;
  status: string;
  type: string;
  datacenterName: string;
  zoneName: string;
  interfaceCount: number;
}

export async function listZctrls(
  client: CliApiClient,
  query: { page: number; pageSize: number; sort?: string; search?: string; filters?: string },
): Promise<{ data: ZoneControllerListItem[]; meta: PaginationMeta }> {
  const result = await client.getZctrls({ query });

  if (result.status !== 200) {
    throw new Error(`Failed to list zone controllers (${result.status})`);
  }

  const data = result.body.data.map((zctrl) => ({
    id: zctrl.id,
    name: zctrl.name,
    status: zctrl.status,
    type: zctrl.type,
    datacenterName: zctrl.datacenter.name,
    zoneName: zctrl.zone?.name ?? '',
    interfaceCount: zctrl.interfaces.length,
  }));

  return { data, meta: result.body.meta };
}

export interface ZoneControllerDetail {
  id: string;
  name: string;
  status: string;
  type: string;
  datacenter: { id: string; name: string };
  zone: { id: string; name: string } | null;
  interfaces: Array<{
    name: string;
    mac_address: string;
    ip_addresses: Array<{ address: string }>;
    enabled: boolean;
    mgmt_only: boolean;
    mark_connected: boolean;
  }>;
}

export async function getZctrl(client: CliApiClient, zctrlId: string): Promise<ZoneControllerDetail> {
  const result = await client.getZctrlById({ params: { zctrlId } });

  if (result.status === 404) {
    throw new Error(`Zone controller ${zctrlId} not found`);
  }
  if (result.status !== 200) {
    throw new Error(`Failed to get zone controller (${result.status})`);
  }

  return result.body;
}
