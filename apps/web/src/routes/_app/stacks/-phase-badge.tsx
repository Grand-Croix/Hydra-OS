import { Badge } from '@repo/ui/components/badge';

// Phase → color, using the exit-code semantics from the engine: converged green,
// in-progress amber, degraded red. Shared across the list, detail, and graph.
const PHASE_STYLES: Record<string, string> = {
  Fulfilled: 'border-transparent bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  Reconciling: 'border-transparent bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  Degraded: 'border-transparent bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  Paused: 'border-transparent bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  Terminating: 'border-transparent bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300',
  Pending: 'border-transparent bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
};

export function StackPhaseBadge({ phase }: { phase: string }) {
  return (
    <Badge variant="outline" className={PHASE_STYLES[phase] ?? PHASE_STYLES.Pending}>
      {phase}
    </Badge>
  );
}
