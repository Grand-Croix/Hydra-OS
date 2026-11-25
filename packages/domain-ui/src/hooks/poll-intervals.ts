// TTL-backed Redis reads poll; Postgres-backed lists refresh on SSE and poll only while a job is open
export const BOOT_TRAIL_POLL_MS = 30_000;
export const HEALTH_SUMMARY_POLL_MS = 60_000;
export const OPEN_JOB_POLL_MS = 10_000;
// one open job's step rows are a small read, so they poll faster than the lists
export const STEP_EVENTS_POLL_MS = 3_000;
// the zone controller flushes job and serial log lines every 5 s, so a faster tail would fetch nothing new
export const LOG_TAIL_POLL_MS = 5_000;
// zone controller step rows can land after the hub marks the job done; the steps pane keeps polling them in for this long
export const STEP_TAIL_GRACE_MS = 30_000;
