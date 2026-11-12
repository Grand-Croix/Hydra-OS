import { useApplyRunner } from '@/lib/apply-context';
import { fleetResetBlock } from '@/lib/fleet-lane';

/** The one launch button for fleet-rebuild, gated by fleetResetBlock and run through the panel's tracker. */
export function FleetRebuildButton({ dirty, planesChange }: { dirty: boolean; planesChange: boolean }) {
  const runner = useApplyRunner();
  const why = fleetResetBlock({ dirty, planesChange, conflict: runner.conflict('fleet-rebuild') });
  return (
    <button
      onClick={() => runner.runOp('fleet-rebuild')}
      disabled={why !== undefined || runner.busy}
      title={why}
      className="bg-status-offline/20 text-status-offline hover:bg-status-offline/30 shrink-0 rounded-md px-3 py-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
    >
      Rebuild fleet ⚠
    </button>
  );
}
