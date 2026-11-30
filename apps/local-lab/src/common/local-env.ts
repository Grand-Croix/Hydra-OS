// LOCAL_BROKKR_* is the pre-rename spelling; reading it keeps a developer's own shell override working.
export const localEnv = (name: string): string | undefined =>
  process.env[`LOCAL_HYDRAOS_${name}`] || process.env[`LOCAL_BROKKR_${name}`] || undefined;
