// the pins layer owns these paths; a module of their own lets the knobs layer skip them without an import cycle
export const MOVING_INPUT_PATHS = ['stackDefaults.spoke.BROKKR_LIVE_VERSION'] as const;

export const MOVING_ALIAS = /^latest(-|$)/;
