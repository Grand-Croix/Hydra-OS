export const API_VERSIONS = {
  v1: '/v1',
} as const;

export type ApiPathGeneration = keyof typeof API_VERSIONS;
