import { CAPABILITY_KINDS, declaredCapabilities } from '@hydrahost/plugin-sdk';
import { describe, expect, it } from 'vitest';

import { snapshotRegistry } from './registry-snapshot.js';
import { capabilitiesOf, type PluginCapabilities } from './resolve-grants.js';

describe('snapshotRegistry', () => {
  it('lists the granted public route ids as route:public items after the other items', () => {
    const capabilities = new Map<string, PluginCapabilities>([
      [
        'acme',
        {
          gates: ['test.gate'],
          csp: { connectSrc: ['https://api.example'] },
          dataAccess: true,
          publicRoutes: ['getOffers'],
          staffCsp: {},
        },
      ],
    ]);

    const rows = snapshotRegistry(
      [{ plugin: { id: 'acme', version: '1.0.0' }, enabled: true, settings: undefined }],
      capabilities,
    );

    expect(rows).toEqual([
      {
        id: 'acme',
        enabled: true,
        settings: undefined,
        grants: ['gate:test.gate', 'csp:https://api.example', 'db:full', 'route:public:getOffers'],
      },
    ]);
  });

  it('lists a granted staff source as a csp-staff item', () => {
    const capabilities = new Map<string, PluginCapabilities>([
      [
        'acme',
        {
          gates: [],
          csp: { connectSrc: ['https://api.example'] },
          dataAccess: false,
          publicRoutes: ['getOffers'],
          staffCsp: { connectSrc: ['https://ops.example'] },
        },
      ],
    ]);

    const rows = snapshotRegistry(
      [{ plugin: { id: 'acme', version: '1.0.0' }, enabled: true, settings: undefined }],
      capabilities,
    );

    expect(rows[0]?.grants).toEqual([
      'csp:https://api.example',
      'route:public:getOffers',
      'csp-staff:https://ops.example',
    ]);
  });

  it('lists each granted item of a manifest that declares every capability kind', () => {
    const manifest = {
      allowedGates: ['provision.authorize'],
      csp: { connectSrc: ['https://api.example'] },
      dataAccess: 'full',
      routePolicy: { default: 'tenant', public: ['getOffers'] },
      staffCsp: { connectSrc: ['https://ops.example'] },
    } satisfies Parameters<typeof capabilitiesOf>[0];
    const declared = declaredCapabilities(manifest);

    const rows = snapshotRegistry(
      [{ plugin: { id: 'acme', version: '1.0.0' }, enabled: true, settings: undefined }],
      new Map([['acme', capabilitiesOf(manifest, new Set(declared))]]),
    );

    expect(new Set(declared.map((item) => item.slice(0, item.indexOf(':'))))).toEqual(new Set(CAPABILITY_KINDS));
    expect(rows[0]?.grants).toEqual(declared);
  });
});
