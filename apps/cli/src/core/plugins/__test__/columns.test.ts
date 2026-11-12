// Pins the WHY text that the doctor prints for every status reason code, and the plugin table at 120 columns.
import type { PluginConfigLayer, PluginStatusRow } from '@repo/api-client';
import { describe, expect, it } from 'vitest';
import { buildRow, computeWidths } from '../../../tui/components/table-renderer.js';
import { pluginColumns, pluginWhy } from '../columns.js';

const OPERATOR_FILE = '/etc/hydraos/hydraos.config.json';
const LAYERS: PluginConfigLayer[] = [{ kind: 'operator-file', spec: OPERATOR_FILE }];

function row(fields: Pick<PluginStatusRow, 'reason'> & Partial<PluginStatusRow>): PluginStatusRow {
  return {
    id: 'p',
    package: '@example/plugin-p',
    version: '1.0.0',
    installedIn: 'hub',
    enabled: false,
    settingSources: {},
    ignoredSettings: [],
    ...fields,
  };
}

describe('pluginWhy', () => {
  it.each<[string, PluginStatusRow, string]>([
    ['default-on', row({ reason: 'default-on' }), 'on by default'],
    ['configured', row({ reason: 'configured' }), 'on: settings are complete'],
    ['layer-on', row({ reason: 'layer-on', layer: OPERATOR_FILE }), 'on in operator file'],
    ['default-off', row({ reason: 'default-off' }), 'off by default'],
    ['layer-off', row({ reason: 'layer-off', layer: 'HYDRAOS_PLUGIN_P_ENABLED' }), 'off in HYDRAOS_PLUGIN_P_ENABLED'],
    [
      'not-configured with missing settings',
      row({ reason: 'not-configured', missingSettings: ['token', 'region'] }),
      'not configured: token, region',
    ],
    [
      'not-configured with no missing setting',
      row({ reason: 'not-configured', missingSettings: [] }),
      'not configured',
    ],
    ['load-failed', row({ reason: 'load-failed' }), 'off: its manifest failed to load'],
    ['no-hub-backend', row({ reason: 'no-hub-backend' }), 'off: no hub backend'],
  ])('prints the why text for %s', (_label, input, text) => {
    expect(pluginWhy(input, LAYERS)).toBe(text);
  });
});

describe('pluginColumns', () => {
  it('shows every plugin id in full when the table shrinks to 120 columns', () => {
    const rows = [
      row({
        id: 'operator-bridge-requests',
        reason: 'default-on',
        enabled: true,
        settingSources: { adminOrganizationId: 'env:BROKKR_ADMIN_ORG_ID' },
      }),
      row({
        id: 'analytics',
        reason: 'configured',
        enabled: true,
        settingSources: {
          clickhouseHost: 'env:CLICKHOUSE_HOST',
          clickhouseUser: 'env:CLICKHOUSE_USER',
          clickhousePassword: 'env:CLICKHOUSE_PASSWORD',
        },
      }),
    ];
    const columns = pluginColumns(LAYERS);
    const widths = computeWidths(columns, rows, 120);
    const lines = rows.map((entry) =>
      buildRow(
        columns.map((column) => column.accessor(entry)),
        widths,
        '│',
      ),
    );

    expect(lines[0]).toContain('│operator-bridge-requests ');
    expect(lines.every((line) => line.length === 120)).toBe(true);
  });
});
