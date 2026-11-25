export const STEP_GROUP_LABELS = {
  prepare: 'Prepare',
  power_cycle: 'Power cycle',
  network_boot: 'Network boot',
  live_setup: 'Connect to the live OS',
  wipe: 'Wipe disks',
  install: 'Install OS',
  restart_os: 'Restart into the OS',
  finish: 'Finish',
  check_in: 'Check-in',
} as const;

export type StepGroupId = keyof typeof STEP_GROUP_LABELS;

const STEP_GROUP_IDS: ReadonlySet<string> = new Set(Object.keys(STEP_GROUP_LABELS));

export function isStepGroupId(value: string): value is StepGroupId {
  return STEP_GROUP_IDS.has(value);
}

// a group a newer zone controller declares reads as its id until this build learns its label
export function stepGroupLabel(id: string): string {
  return isStepGroupId(id) ? STEP_GROUP_LABELS[id] : id;
}

// rows the hub stamps itself are never in the zone controller plan
export const HUB_STEP_GROUPS: ReadonlyMap<string, StepGroupId> = new Map<string, StepGroupId>([
  ['phone_home', 'check_in'],
]);

export interface SagaPlanStep {
  step_name: string;
  operation: string | null;
  group: string | null;
}

/** The result of the `__plan__` running row: every step of the plan in run order. */
export interface SagaPlanManifest {
  steps: SagaPlanStep[];
}
