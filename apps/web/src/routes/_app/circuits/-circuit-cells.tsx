import type { Circuit, CircuitTermination, CircuitTerminationSide } from '@repo/api-client';
import { EmptyCell } from '~/components/empty-cell';
import { SummaryChip } from '~/components/summary-chips';

export function terminationOn(circuit: Circuit, side: CircuitTerminationSide): CircuitTermination | undefined {
  return circuit.terminations.find((termination) => termination.termSide === side);
}

/** Where a side ends: its zone, or the provider network when it ends off-site. */
export function TerminationEndpoint({ termination }: { termination: CircuitTermination | undefined }) {
  if (termination?.zone) return <SummaryChip kind="zone" summary={termination.zone} />;
  if (termination?.providerNetwork) return <SummaryChip kind="providerNetwork" summary={termination.providerNetwork} />;
  return <EmptyCell />;
}
