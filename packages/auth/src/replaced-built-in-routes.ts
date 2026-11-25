export const REPLACED_SSO_MANAGEMENT_PATHS: readonly string[] = [
  '/sso/register',
  '/sso/providers',
  '/sso/get-provider',
  '/sso/update-provider',
  '/sso/delete-provider',
  '/sso/request-domain-verification',
  '/sso/verify-domain',
];

interface PluginEndpoints {
  endpoints: Record<string, { path?: unknown }>;
}

// the hub replaces every HTTP route of these plugins, so the list follows the plugin and not a hand-kept copy
export function httpEndpointPaths(plugin: PluginEndpoints): string[] {
  return Object.values(plugin.endpoints)
    .map((endpoint) => endpoint.path)
    .filter((path): path is string => typeof path === 'string');
}
