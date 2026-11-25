import type { LifecycleJobEvent } from '@repo/api-client';

/** The last deadline the zone controller published for the step; the running notification that carries it can follow the first. */
export function stepDeadlineAtMs(
  events: readonly LifecycleJobEvent[],
  step: { sagaName: string; stepName: string; attempt: number },
): number | null {
  let deadline: number | null = null;
  for (const event of events) {
    if (event.sagaName !== step.sagaName || event.stepName !== step.stepName || event.attempt !== step.attempt)
      continue;
    if (event.deadlineAtMs !== null) deadline = event.deadlineAtMs;
  }
  return deadline;
}
