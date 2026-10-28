import type { ActiveZone, PrefixRole } from './brokkr-state.reader';

const PREFIX_ROLE_LABELS: Record<PrefixRole, string> = {
  MANAGEMENT: 'Management',
  PRIMARY: 'Primary',
  COMMON: 'Common',
};

function zoneKey(zone: Pick<ActiveZone, 'id' | 'uuidSuffix'>): string {
  return zone.uuidSuffix ?? zone.id;
}

function zoneLabel(zone: Pick<ActiveZone, 'id' | 'name' | 'uuidSuffix'>): string {
  return `(${zoneKey(zone)}) - ${zone.name}`;
}

export function zoneObjectNames(zone: Pick<ActiveZone, 'id' | 'name' | 'uuidSuffix'>) {
  const label = zoneLabel(zone);
  return {
    zoneGroup: `Brokkr Zone ${label}`,
    bridgeGroup: `Brokkr Zone Bridges ${label}`,
    hostsGroup: `Brokkr Zone Hosts ${label}`,
    network: `Brokkr Zone ${label}`,
    policyBridgeHosts: `Brokkr Zone Bridges to Hosts ${label}`,
    policySupport: `Brokkr Zone Support ${label}`,
    policyHydraAdmins: `Brokkr Zone Hydra-Admins ${label}`,
  } as const;
}

export function networkResourceName(zone: Pick<ActiveZone, 'id' | 'uuidSuffix'>, role: PrefixRole): string {
  return `(${zoneKey(zone)}) ${PREFIX_ROLE_LABELS[role]}`;
}

export function bridgeSetupKeyName(zone: Pick<ActiveZone, 'id' | 'name' | 'uuidSuffix'>, bridgeName?: string): string {
  const base = `Brokkr Bridge ${zoneLabel(zone)}`;
  return bridgeName ? `${base} - ${bridgeName}` : base;
}

export function jitGrantName(
  zone: Pick<ActiveZone, 'id' | 'name' | 'uuidSuffix'>,
  requester: string,
  shortId: string,
): string {
  return `Brokkr JIT ${zoneLabel(zone)} - ${requester} - ${shortId}`;
}
