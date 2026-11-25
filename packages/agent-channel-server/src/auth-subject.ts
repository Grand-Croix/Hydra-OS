// Authenticated caller identity attached by the bearer-token auth interceptor; minting/verification stays app-side.

export interface DeviceSubject {
  kind: 'device';
  deviceId: string;
  issuedAt: number;
}

export interface DiscoverySubject {
  kind: 'discovery';
  discoveryId: string;
  issuedAt: number;
  expiresAt: number;
}

// A zone controller host's agent (the DEB replacement). Distinct from 'device' so authorization on the
// setup.* secret-delivery jobs can tell a bootstrap-eligible zone controller from arbitrary bare metal.
// The `kind` literal and `bridgeId` member are wire values and stay.
export interface ZctrlSubject {
  kind: 'bridge';
  bridgeId: string;
  issuedAt: number;
}

// Single-use credential that may only be exchanged via RenewToken for a fresh token of the granted kind.
export interface BootstrapSubject {
  kind: 'bootstrap';
  grants: 'device' | 'discovery';
  subjectId: string;
  tokenHash: string;
  issuedAt: number;
  expiresAt: number;
}

export type AuthSubject = DeviceSubject | DiscoverySubject | ZctrlSubject | BootstrapSubject;

/** @deprecated Use `ZctrlSubject`. */
export type BridgeSubject = ZctrlSubject;
