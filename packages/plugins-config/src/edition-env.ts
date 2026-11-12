export function aliasForceBoss(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (env.HH_FORCE_BOSS !== 'true' || (env.HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED?.trim() ?? '') !== '') return env;
  return { ...env, HYDRAOS_PLUGIN_MANAGED_EDITION_ENABLED: 'false', HYDRAOS_BASE_PRESET: '' };
}
