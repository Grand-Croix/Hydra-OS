// Proves every DELETE route that takes no meaningful body accepts a request sent without one.
// Express 5 leaves req.body undefined on a bodyless DELETE, so a required body: z.object({}) rejects curl's plain `curl -X DELETE`.

import { describe, expect, it } from 'vitest';
import { contract } from '../contract/index';

const BODYLESS_DELETE_ROUTES = [
  'deleteAsn',
  'deleteBgpPeerGroup',
  'deletePrefixList',
  'deletePrefixListRule',
  'deleteBgpSession',
  'decommissionCdu',
  'deleteProvider',
  'deleteProviderNetwork',
  'deleteCircuitType',
  'deleteCircuit',
  'deleteCircuitTermination',
  'deleteCloudInitTemplate',
  'deleteDcimInterface',
  'deleteDcimRack',
  'deleteDcimCable',
  'deleteDcimConsolePort',
  'deleteDcimConsoleServerPort',
  'deleteDcimPowerPort',
  'deleteDcimPowerOutlet',
  'deleteDcimFrontPort',
  'deleteDcimRearPort',
  'deleteDeviceModel',
  'deleteFacility',
  'deleteColocation',
  'detachColocationZone',
  'deleteGateway',
  'deleteIpamRole',
  'deleteManufacturer',
  'decommissionPatchPanel',
  'decommissionPdu',
  'unassignDeviceFromRack',
  'decommissionRackBrush',
  'deleteDcimRackRole',
  'deleteRegion',
  'decommissionRouter',
  'revokeServiceUserApiKey',
  'decommissionSwitch',
  'deleteTag',
  'unassignTag',
  'deleteVlanGroup',
  'deleteWebhook',
] as const;

describe('bodyless DELETE routes', () => {
  it.each(BODYLESS_DELETE_ROUTES)('%s accepts a request sent with no body', (name) => {
    const route = contract[name];

    expect(route.method).toBe('DELETE');
    expect('body' in route).toBe(true);
    if (!('body' in route)) return;
    expect(route.body.safeParse(undefined).success).toBe(true);
  });
});
