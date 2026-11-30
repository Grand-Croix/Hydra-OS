import { describe, expect, it } from 'vitest';

import { defineConfig } from './config.js';
import { hydraosConfigSchema } from './hydraos-config.js';

const NOMAD = '@hydrahost/plugin-nomad';

describe('defineConfig', () => {
  it('accepts an unknown package with any settings', () => {
    const entry = { package: '@example/hydraos-plugin-foo', settings: { region: 'eu', retries: 3 } };

    expect(defineConfig({ plugins: [entry] }).plugins).toEqual([entry]);
  });

  it('keeps plugins unset for a file that only extends a preset', () => {
    const config = defineConfig({ extends: ['@example/hydraos-preset'] });

    expect(config.plugins).toBeUndefined();
    expect(config.extends).toEqual(['@example/hydraos-preset']);
  });

  it('accepts typed settings for a plugin that exports its config', () => {
    const entry = { package: NOMAD, settings: { address: 'http://nomad.internal:4646', timeoutMs: 5000 } };

    expect(defineConfig({ plugins: [entry] }).plugins).toEqual([entry]);
  });

  it('rejects a wrong-typed setting for a plugin that exports its config', () => {
    const config = defineConfig({
      // @ts-expect-error timeoutMs is a number
      plugins: [{ package: NOMAD, settings: { timeoutMs: 'slow' } }],
    });

    expect(config.plugins).toHaveLength(1);
  });

  it('rejects an extra setting for a plugin that exports its config', () => {
    const config = defineConfig({
      // @ts-expect-error nomad has no jobPriority setting
      plugins: [{ package: NOMAD, settings: { jobPriority: 50 } }],
    });

    expect(config.plugins).toHaveLength(1);
  });

  it('accepts bind and the record form of prefer', () => {
    const config = defineConfig({
      bind: { 'hydraos/geocoder/v1': 'radar-geocoding', 'hydraos/east-west-fabric/v1': { INFINIBAND: 'ufm' } },
      prefer: { 'hydraos/lead-capture/v1': ['hubspot-leads', 'salesforce-leads'] },
    });

    expect(hydraosConfigSchema.parse(config)).toMatchObject({ bind: config.bind, prefer: config.prefer });
  });

  it('accepts grants keyed by plugin id', () => {
    const config = defineConfig({ grants: { a: ['gate:x', 'db:full'] } });

    expect(hydraosConfigSchema.parse(config)).toMatchObject({ grants: config.grants });
  });
});
