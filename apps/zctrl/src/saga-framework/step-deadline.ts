import type { StepDeadline } from './saga.types';

export type DeadlinePublisher = (deadline: StepDeadline) => Promise<void>;

// a lost deadline only costs the hub its countdown, so the failure goes to the caller's logger and never up the stack
export async function publishStepDeadline(
  publish: DeadlinePublisher | undefined,
  budgetMs: number | null,
  now: () => number,
  onFailure: (error: unknown) => void | Promise<void>,
): Promise<void> {
  if (publish === undefined || budgetMs === null) return;
  try {
    await publish({ deadline_at_ms: now() + budgetMs, budget_ms: budgetMs });
  } catch (error) {
    await onFailure(error);
  }
}
