// the TS copy of the simulator engine's shape rules (apps/local-sim schema.py), which stays the authority.
// both sides pin these literals against each other: fleet-rules.parity.spec.ts and test_schema_rules_parity.py.

export const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
export const NAME_MAX_LEN = 64;
export const MAC_RE = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/;
export const BMC_CRED_RE = /^[A-Za-z0-9._-]{1,32}$/;
export const CAPS = { cpus: 256, memory_mb: 1048576, disk_gb: 4096 } as const;
