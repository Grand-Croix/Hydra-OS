import type { PluginStatus } from '@repo/api-client';
import { Box, Text } from 'ink';
import React from 'react';
import { getApiUrl } from '../../config/env.js';
import type { CliApiClient } from '../../core/client.js';
import { getPluginStatus } from '../../core/plugins/status.js';
import { ErrorView } from '../components/error-view.js';
import { Loading } from '../components/loading.js';
import { PluginStatusView } from '../components/plugin-status-view.js';
import { useAsync, useBackQuitKeys } from '../hooks.js';
import { useRouter } from '../router.js';

function PluginStatusPanel({ status, hubUrl, onBack }: { status: PluginStatus; hubUrl: string; onBack: () => void }) {
  useBackQuitKeys(onBack);

  return (
    <Box flexDirection="column" paddingX={1}>
      <PluginStatusView status={status} hubUrl={hubUrl} />
      <Box marginTop={1}>
        <Text>esc back · q quit</Text>
      </Box>
    </Box>
  );
}

export function PluginsScreen({ client }: { client: CliApiClient }) {
  const { pop } = useRouter();
  const hubUrl = getApiUrl();
  const { data, loading, error } = useAsync(() => getPluginStatus(client, hubUrl), []);

  if (loading) return <Loading message="Fetching plugin status..." />;
  if (error) return <ErrorView message={error} onBack={pop} />;
  if (!data) return <ErrorView message="The hub sent no plugin status" onBack={pop} />;

  return <PluginStatusPanel status={data} hubUrl={hubUrl} onBack={pop} />;
}
