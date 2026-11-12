import { StackPhase } from '@repo/database';

// The engine's extra 'Removing' and 'Failed' phases fold into Terminating and Degraded.
export function toStackPhase(enginePhase: string): StackPhase {
  switch (enginePhase) {
    case 'Reconciling':
      return StackPhase.Reconciling;
    case 'Fulfilled':
      return StackPhase.Fulfilled;
    case 'Degraded':
    case 'Failed':
      return StackPhase.Degraded;
    case 'Paused':
      return StackPhase.Paused;
    case 'Removing':
    case 'Terminating':
      return StackPhase.Terminating;
    default:
      return StackPhase.Pending;
  }
}
