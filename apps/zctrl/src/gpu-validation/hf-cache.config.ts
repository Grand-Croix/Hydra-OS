export interface HfCacheConfig {
  endpoint: string | null;
  token: string | null;
}

export function readHfCacheConfig(env: NodeJS.ProcessEnv = process.env): HfCacheConfig {
  return {
    endpoint: env.HF_ENDPOINT?.trim() || null,
    token: env.HF_TOKEN?.trim() || null,
  };
}
