import { vi } from 'vitest';

import type { JsonRecord, RedfishBaseHandler } from '../vendor/base/base.js';

export const HGX_BASEBOARD_PATH = '/redfish/v1/Systems/HGX_Baseboard_0';
export const HOST_SYSTEM_PATH = '/redfish/v1/Systems/System_0';
export const HOST_SYSTEM_UUID = '09839538-6E04-11F0-01B7-9C6B00B82D9B';

export function hgxAmiMultiSystemBlob(): Record<string, JsonRecord> {
  return {
    '/redfish': { v1: '/redfish/v1' },
    '/redfish/v1': {
      Vendor: 'AMI',
      RedfishVersion: '1.15.1',
      Oem: {},
      Systems: { '@odata.id': '/redfish/v1/Systems' },
      Managers: { '@odata.id': '/redfish/v1/Managers' },
    },
    '/redfish/v1/Systems': {
      Members: [{ '@odata.id': HGX_BASEBOARD_PATH }, { '@odata.id': HOST_SYSTEM_PATH }],
    },
    [HGX_BASEBOARD_PATH]: {
      '@odata.id': HGX_BASEBOARD_PATH,
      Id: 'HGX_Baseboard_0',
      PowerState: 'On',
      Links: { ManagedBy: [{ '@odata.id': '/redfish/v1/Managers/HGX_BMC_0' }] },
    },
    [HOST_SYSTEM_PATH]: {
      '@odata.id': HOST_SYSTEM_PATH,
      Id: 'System_0',
      UUID: HOST_SYSTEM_UUID,
      PowerState: 'On',
      Bios: { '@odata.id': `${HOST_SYSTEM_PATH}/Bios` },
      Actions: {
        '#ComputerSystem.Reset': { target: `${HOST_SYSTEM_PATH}/Actions/ComputerSystem.Reset` },
      },
      Links: { ManagedBy: [{ '@odata.id': '/redfish/v1/Managers/BMC_0' }] },
    },
    '/redfish/v1/Managers/HGX_BMC_0': { ManagerType: 'BMC', Model: 'OpenBmc' },
    '/redfish/v1/Managers/BMC_0': { ManagerType: 'BMC', Model: '822949622' },
    [`${HOST_SYSTEM_PATH}/Bios`]: {
      AttributeRegistry: 'BiosAttributeRegistryA3067.10.39.0',
      Attributes: {
        ARUF_ADV_2A5: 'Enabled',
        ARUF_ADV_2A6: 'Enabled',
        ASRR_ADV_009: 'Enabled',
        ARUF_ADV_2A3: 'Enabled',
        ASRR_ADV_00A: 'Enabled',
        ARUF_ADV_2BB: 'Disabled',
      },
      '@Redfish.Settings': { SettingsObject: { '@odata.id': `${HOST_SYSTEM_PATH}/Bios/SD` } },
    },
    [`${HOST_SYSTEM_PATH}/Bios/SD`]: { Attributes: {} },
  };
}

export function serveBlob(handler: RedfishBaseHandler, blob: Record<string, JsonRecord>): string[] {
  const queried: string[] = [];
  vi.spyOn(handler, 'fetch').mockImplementation((_method: string, endpoint: string) => {
    queried.push(endpoint);
    return Promise.resolve(blob[endpoint] ?? {});
  });
  return queried;
}
