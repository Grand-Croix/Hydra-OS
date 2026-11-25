// a provider, not a lifecycle gate: attach must complete before zone controller provisioning, and gate deferral doesn't compose with billing's `provision.authorize`.

export interface ClusterAttachRequest {
  deploymentId: string;
  deviceId: string;
  organizationId: string;
  zoneId: string;
}

export interface ClusterAttachResult {
  clusterId: string;
  /** Set while the fabric write is still in flight: the host must not reach the zone controller before the provider reports
   * `deployment.fabric_applied`; `deployment.fabric_failed` ends the provision instead. */
  pendingReason?: string;
}

export interface ClusterDetachRequest {
  deploymentId: string;
  deviceId: string;
  organizationId: string;
}

export interface ClusterNetworkProvider {
  readonly provider: string;
  attach(request: ClusterAttachRequest): Promise<ClusterAttachResult>;
  detach(request: ClusterDetachRequest): Promise<void>;
}
