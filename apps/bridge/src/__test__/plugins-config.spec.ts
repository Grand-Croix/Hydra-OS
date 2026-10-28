import { definePlugin } from '@hydrahost/plugin-sdk';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { loadOptionalBridgePluginEntries, ufmBridgeSettings } from '../plugins.config';

const fakeUfmManifest = definePlugin({
  id: 'ufm',
  version: '0.0.0',
  configSchema: z.object({}).passthrough(),
});

function requireReturning(modules: Record<string, unknown>) {
  return (specifier: string): unknown => {
    if (specifier in modules) return modules[specifier];
    throw Object.assign(new Error(`Cannot find module '${specifier}'`), { code: 'MODULE_NOT_FOUND' });
  };
}

function recordingLogger() {
  return { warn: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() };
}

describe('optional bridge plugins', () => {
  it('registers nothing when the ufm package is absent, as in the public tree', () => {
    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: 'true' }, requireReturning({}))).toEqual([]);
  });

  it('stays silent when the ufm package is absent and its flag is off', () => {
    const logger = recordingLogger();

    loadOptionalBridgePluginEntries({}, requireReturning({}), logger);

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('logs an error naming the plugin and the missing module when the flag is on but the package is absent', () => {
    const logger = recordingLogger();
    const missingDependency = (): unknown => {
      throw Object.assign(new Error("Cannot find module 'undici'"), { code: 'MODULE_NOT_FOUND' });
    };

    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: 'true' }, missingDependency, logger)).toEqual(
      [],
    );

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [message] = logger.error.mock.calls[0];
    expect(message).toContain('@hydrahost/plugin-ufm');
    expect(message).toContain('BRIDGE_PLUGIN_UFM_ENABLED');
    expect(message).toContain("Cannot find module 'undici'");
  });

  it('keeps ufm disabled unless BRIDGE_PLUGIN_UFM_ENABLED is true', () => {
    const requireFn = requireReturning({ '@hydrahost/plugin-ufm': { ufmManifest: fakeUfmManifest } });

    expect(loadOptionalBridgePluginEntries({}, requireFn)[0].enabled).toBe(false);
    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: 'yes' }, requireFn)[0].enabled).toBe(false);
    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: ' TRUE ' }, requireFn)[0].enabled).toBe(true);
  });

  it('skips a ufm package that fails to load instead of failing the bridge, and says so when enabled', () => {
    const logger = recordingLogger();
    const broken = (): unknown => {
      throw new SyntaxError('Unexpected token');
    };

    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: 'true' }, broken, logger)).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Unexpected token'));

    expect(loadOptionalBridgePluginEntries({}, broken, logger)).toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('present but failed to load'));
  });

  it('skips a ufm package without the manifest export', () => {
    const logger = recordingLogger();
    const requireFn = requireReturning({ '@hydrahost/plugin-ufm': { somethingElse: true } });

    expect(loadOptionalBridgePluginEntries({ BRIDGE_PLUGIN_UFM_ENABLED: 'true' }, requireFn, logger)).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("no 'ufmManifest' export"));
  });
});

describe('ufmBridgeSettings', () => {
  it('maps the UFM environment into the bridge settings', () => {
    expect(
      ufmBridgeSettings({
        UFM_URLS: 'https://10.0.0.2:9443, https://10.0.0.3:9443',
        UFM_USERNAME: 'admin',
        UFM_PASSWORD: 'pw',
        UFM_TLS_VERIFY: 'false',
        UFM_CA_FILE: ' /etc/brokkr/ufm-ca.pem ',
        UFM_REQUEST_TIMEOUT_MS: '5000',
        UFM_VERIFY_ATTEMPTS: '8',
        UFM_VERIFY_INTERVAL_MS: '500',
        UFM_SUPPORTED_MAJORS: '6, 7',
      }),
    ).toEqual({
      bridge: {
        urls: ['https://10.0.0.2:9443', 'https://10.0.0.3:9443'],
        username: 'admin',
        password: 'pw',
        tlsVerify: false,
        caFile: '/etc/brokkr/ufm-ca.pem',
        requestTimeoutMs: 5000,
        verifyAttempts: 8,
        verifyIntervalMs: 500,
        supportedMajors: [6, 7],
      },
    });
  });

  it('leaves unset and blank values to the plugin defaults', () => {
    expect(ufmBridgeSettings({ UFM_USERNAME: 'admin', UFM_PASSWORD: 'pw', UFM_CA_FILE: '  ' })).toEqual({
      bridge: { username: 'admin', password: 'pw' },
    });
  });

  it('passes an unrecognised TLS flag through so the plugin schema rejects it at boot', () => {
    expect(ufmBridgeSettings({ UFM_TLS_VERIFY: 'maybe' }).bridge.tlsVerify).toBe('maybe');
  });
});
