export const OP_LEASE_GATE = Symbol('OP_LEASE_GATE');

/** Every stack-mutating entry calls this first; it throws a 409 naming the scenario run that holds the
 *  stack lease, unless `owner` is that run. */
export interface OpLeaseGate {
  assertStackFree(what: string, owner?: string): void;
}

export const NULL_OP_LEASE_GATE: OpLeaseGate = {
  assertStackFree: () => undefined,
};
