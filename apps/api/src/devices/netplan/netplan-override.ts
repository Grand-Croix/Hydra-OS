export interface NetplanOverrideSources {
  netplanOverride?: string | null;
  server?: { netplanOverride?: string | null } | null;
}

export function resolveOperatorNetplanOverride(device: NetplanOverrideSources): string | null {
  const override = device.server?.netplanOverride ?? device.netplanOverride;
  return override && override.trim().length > 0 ? override : null;
}
