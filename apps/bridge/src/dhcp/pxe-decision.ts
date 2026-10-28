import type { PxeOutcome } from '@repo/utils';

import type { DhcpMode } from './dhcp.config.js';

export type PxeDecision = PxeOutcome;

// the modes a decision is recorded under; the dhcp:pxe hash reader builds its enum from this tuple
export const PXE_DECISION_MODES = ['PROXY', 'AUTHORITATIVE'] as const satisfies readonly Exclude<DhcpMode, 'OFF'>[];
export type PxeDecisionMode = (typeof PXE_DECISION_MODES)[number];

// what the engine answered a client that did not ask to network boot; the dhcp:client marker reader builds its enum from this tuple
export const CLIENT_LEASE_OUTCOMES = ['offered', 'leased'] as const;
export type ClientLeaseOutcome = (typeof CLIENT_LEASE_OUTCOMES)[number];

// the client lease rides on the pxe observer because it is the same engine seam; a live OS asking for an address is
// the one non-pxe request a boot wait needs to see
export interface PxeObserver {
  onDecision(mac: string, decision: PxeDecision, mode: PxeDecisionMode): void;
  onClientLease?(mac: string, outcome: ClientLeaseOutcome, mode: PxeDecisionMode, ip: string): void;
}

export const NOOP_PXE_OBSERVER: PxeObserver = { onDecision: () => undefined, onClientLease: () => undefined };

export const PXE_DECISION_TTL_SECONDS = 7 * 24 * 60 * 60;
