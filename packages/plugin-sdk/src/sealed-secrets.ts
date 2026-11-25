/** Host-provided token for writing and revealing zone-sealed secrets on behalf of a named actor; the host keeps the hub key, seals, and audits. Trust boundary: the host records `actor` as given and checks no permission, so the plugin must admit only callers trusted to assert one (e.g. `PluginOperatorGuard`).
 * @experimental */
export const PLUGIN_SEALED_SECRETS = Symbol.for('@hydrahost/plugin-sdk/PLUGIN_SEALED_SECRETS');

/** Who the operation is performed for; audit rows and `createdBy` name this user, never the calling key.
 * @experimental */
export interface PluginSecretActor {
  /** User the write or reveal is attributed to (session user, or the API key's owner). */
  userId: string;
  /** That user's email, echoed back as `createdBy`. */
  email: string;
  /** Set when the actor authenticated with an API key; recorded in the audit payload. */
  apiKeyId?: string;
}

/** Version metadata of one stored secret. Never carries secret material.
 * @experimental */
export interface PluginSecretVersion {
  version: number;
  purpose: string;
  kind: string;
  /** ISO-8601 timestamp. */
  createdAt: string;
  /** Email of the writer, or their user id when no email resolves. */
  createdBy: string;
  /** ISO-8601 timestamp; set once the sealing zone key was superseded and the version can no longer be opened. */
  invalidatedAt: string | null;
}

/** @experimental */
export interface PluginWriteDeviceSecretRequest {
  deviceId: string;
  /** A stored `DeviceSecretPurpose`; the host rejects token-atom purposes with 400. */
  purpose: string;
  /** A `DeviceSecretKind`. */
  kind: string;
  /** Plaintext material; sealed to the device's zone and never stored in the clear. */
  secret: Record<string, string>;
  actor: PluginSecretActor;
}

/** @experimental */
export interface PluginRequestDeviceSecretRevealRequest {
  deviceId: string;
  purpose: string;
  version: number;
  actor: PluginSecretActor;
}

/** @experimental */
export interface PluginDeviceSecretRevealStatusRequest {
  deviceId: string;
  /** Id returned by `requestDeviceSecretReveal`; only the actor who requested it can read it. */
  requestId: string;
  actor: PluginSecretActor;
}

/** `pending`: in flight (45s). `ready`: plaintext, returned once then discarded. `unavailable`: terminal
 * (already returned, expired, unopenable, or hub crypto dormant) — request a new reveal. @experimental */
export type PluginSecretRevealStatus =
  | { status: 'pending'; secret: null }
  | { status: 'ready'; secret: Record<string, string> }
  | { status: 'unavailable'; secret: null };

/** @experimental */
export interface PluginWriteZoneSecretRequest {
  zoneId: string;
  /** A `ZoneSecretPurpose` (SNMP_DEFAULT, NETRIS_CREDENTIALS, THANOS_CREDENTIALS, SNMP_PDU, SNMP_SWITCH, REDISCLOUD_ZONE_ACL). */
  purpose: string;
  /** A `DeviceSecretKind`. */
  kind: string;
  /** Plaintext material; sealed to the zone and never stored in the clear. */
  secret: Record<string, string>;
  /** Return the purpose's newest live version instead of writing when one exists (get-or-create). */
  ifAbsent?: boolean;
  actor: PluginSecretActor;
}

/** Failures reject with the host's HTTP exceptions: 400 bad purpose or kind, 404 unknown device or version, 409 hub key dormant, zone not enrolled, or version invalidated.
 * @experimental */
export interface PluginSealedSecrets {
  /** Seal `secret` to the device's zone and append it as the purpose's next version. */
  writeDeviceSecret(input: PluginWriteDeviceSecretRequest): Promise<PluginSecretVersion>;

  /** Every stored version of the device's secrets, newest first per purpose; stale-key versions show as invalidated. */
  listDeviceSecretVersions(input: { deviceId: string }): Promise<PluginSecretVersion[]>;

  /** Queue the version to the zone's zone controller to open; poll `getDeviceSecretRevealStatus` with the returned id. */
  requestDeviceSecretReveal(
    input: PluginRequestDeviceSecretRevealRequest,
  ): Promise<{ requestId: string; status: 'pending' }>;

  /** Read the zone controller's reply. A ready reply is consumed by this call. */
  getDeviceSecretRevealStatus(input: PluginDeviceSecretRevealStatusRequest): Promise<PluginSecretRevealStatus>;

  /** Seal `secret` to the zone as the purpose's next version; `created` is false when `ifAbsent` reused one (404 unknown zone). */
  writeZoneSecret(input: PluginWriteZoneSecretRequest): Promise<{ created: boolean; version: PluginSecretVersion }>;

  /** Every stored version of the zone's secrets, newest first per purpose; stale-key versions show as invalidated. */
  listZoneSecretVersions(input: { zoneId: string }): Promise<PluginSecretVersion[]>;

  /** Queue a zone-secret version to the zone's zone controller to open; poll `getZoneSecretRevealStatus` with the returned id. */
  requestZoneSecretReveal(input: {
    zoneId: string;
    purpose: string;
    version: number;
    actor: PluginSecretActor;
  }): Promise<{ requestId: string; status: 'pending' }>;

  /** Read the zone controller's reply for the requesting actor. A ready reply is consumed by this call. */
  getZoneSecretRevealStatus(input: {
    zoneId: string;
    requestId: string;
    actor: PluginSecretActor;
  }): Promise<PluginSecretRevealStatus>;
}
