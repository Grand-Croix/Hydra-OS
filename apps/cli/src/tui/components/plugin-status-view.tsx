import type { PluginStatus } from '@repo/api-client';
import { Box, Text } from 'ink';
import React from 'react';
import { contractColumns, grantColumns, layerChain, notBoundLines, pluginColumns } from '../../core/plugins/columns.js';
import { StaticTable } from './static-table.js';

const LABEL_WIDTH = 16;

function headerLine(label: string, value: string): string {
  return `${label.padEnd(LABEL_WIDTH)}${value}`;
}

export function PluginStatusView({ status, hubUrl }: { status: PluginStatus; hubUrl: string }) {
  const enabled = status.plugins.filter((row) => row.enabled).length;
  const notBound = notBoundLines(status.bindings);
  // a hub before 1.7.0 serves the route without grants
  const grants = (status.grants ?? []).filter((row) => row.declared.length > 0 || row.granted.length > 0);

  return (
    <Box flexDirection="column">
      <Text>{headerLine('Hub', `${hubUrl}   SDK ${status.sdkVersion}`)}</Text>
      <Text>{headerLine('Config layers', layerChain(status.configLayers))}</Text>
      <Text>{headerLine('Plugins', `${status.plugins.length} installed, ${enabled} enabled`)}</Text>
      <Box marginTop={1}>
        <StaticTable columns={pluginColumns(status.configLayers)} rows={status.plugins} />
      </Box>
      {status.bindings.length > 0 && (
        <Box marginTop={1}>
          <StaticTable columns={contractColumns(status.configLayers)} rows={status.bindings} />
        </Box>
      )}
      {grants.length > 0 && (
        <Box marginTop={1}>
          <StaticTable columns={grantColumns(status.configLayers)} rows={grants} />
        </Box>
      )}
      {notBound.length > 0 && (
        <Box marginTop={1} flexDirection="column">
          <Text>Not bound (other contributions stay active)</Text>
          {notBound.map((line) => (
            <Box key={line} paddingLeft={2}>
              <Text>{line}</Text>
            </Box>
          ))}
        </Box>
      )}
      {status.notices.length > 0 && (
        <Box marginTop={1} flexDirection="column">
          <Text>Notices</Text>
          {status.notices.map((notice) => (
            <Box key={`${notice.code}:${notice.message}`} paddingLeft={2}>
              <Text color={notice.level === 'warn' ? 'yellow' : undefined}>
                {`${notice.level.padEnd(4)}  ${notice.message}`}
              </Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
