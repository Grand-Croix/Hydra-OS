import type { OrganizationMembershipRole, TenantType } from '@hydrahost/plugin-sdk';
import type { DeviceDiagnosticsType } from '@repo/database';

// Deployment context carried by failure events; events use `null` when the device isn't rented out.
type FailureDeployment = {
  id: string;
  customerOrganizationId: string;
  operatingSystemName: string | null;
  deployer: {
    email: string;
    // Optional on User; null when the deployer never set a name.
    firstName: string | null;
    lastName: string | null;
  };
};

// Public plugin contract: renames break subscribers — keep the old event firing until subscribers migrate, or bump the SDK major.
declare module '@hydrahost/plugin-sdk' {
  interface BrokkrEventMap {
    'organization.created': {
      id: string;
      name: string;
      tenantType: TenantType;
    };

    'member.added': {
      organizationId: string;
      userId: string;
      email: string;
      firstName: string;
      lastName: string;
      role: OrganizationMembershipRole;
    };

    'member.removed': {
      organizationId: string;
      userId: string;
      email: string;
    };

    'zone.created': {
      id: string;
      name: string;
      networkType: string;
    };

    'zone.deactivated': {
      id: string;
    };

    'zone.alert': {
      zoneId: string;
      zoneName: string;
      lastHeartbeatAt: Date;
      timeSinceHeartbeatSeconds: number;
      deviceCount: number;
      activeRentalsCount: number;
    };

    // Single-bridge outage inside an otherwise-online zone (zone.alert covers whole-zone outages).
    'bridge.alert': {
      deviceId: string;
      instanceId: string;
      zoneId: string;
      zoneName: string;
      lastSeenAt: Date;
      offlineSince: Date;
      timeSinceLastSeenSeconds: number;
      bridgeVersion: string | null;
    };

    /** Fired only for Server-role devices; commissioning/qualify hosts (role=null until Acknowledge) and other roles are excluded.
     * `deployment` is the active deployment or null — filter on it for customer-impacting failures only. */
    'device.failed': {
      deviceId: string;
      deviceName: string;
      primaryIp: string | null;
      // Derived from the type of the job whose status write failed the device; 'status_failed' when none is recorded.
      failureClass: 'provision_failed' | 'deprovision_failed' | 'commission_failed' | 'status_failed';
      // The LifecycleJob id behind the failure, or null when it came from a legacy Job or no job at all.
      lifecycleJobId: string | null;
      // The failing job's error, truncated to 300 chars.
      errorSummary: string | null;
      occurredAt: Date;
      deployment: FailureDeployment | null;
    };

    // Device-reported diagnostics that carried a non-empty `errors` array.
    'device.diagnostics.failed': {
      deviceId: string;
      deviceName: string;
      // Stable per-episode id (the diagnostics row id) so distinct reports don't collapse.
      episodeKey: string;
      type: DeviceDiagnosticsType;
      errors: string[];
      // Never null: diagnostics rows are always written against an active deployment.
      deployment: FailureDeployment;
    };
  }
}

export {};
