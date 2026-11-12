import { useState, type ReactNode } from 'react';

import { FleetRebuildButton } from '@/components/config/fleet-rebuild-button';
import { GateModal } from '@/components/console';
import { PendingChanges } from '@/components/pending-banner';
import { IconButton } from '@/components/ui/icon-button';
import type { ApplyRow } from '@/features/config/apply-model';
import { RUN_STATUS_TEXT } from '@/features/dashboard/dashboard-model';
import { useApplyStore } from '@/lib/apply-context';
import { fmtAgo } from '@/lib/format';
import { usePaintedHtml } from '@/lib/use-log-stream';

const BOX = 'rounded-md border px-3 py-2 text-[11px]';
const WARN = `${BOX} border-status-warning/50 bg-status-warning/10 text-status-warning`;
const BAD = `${BOX} border-status-offline/50 bg-status-offline/10 text-status-offline`;
// the planes row has no node drift to list
const FLEET_DRIFT_ROWS: ReadonlySet<string> = new Set(['fleet', 'fleet-bake']);

/** One place to apply every config change, on every /config page. The row's action comes from the
 *  class the path declares, so nothing here decides what a change costs. */
export function ApplyPanel() {
  const apply = useApplyStore();
  const log = usePaintedHtml(apply.stream.logRef, apply.stream.logHtml || 'applying…');
  // a page can start a run through runOp in any panel state, so its gate and its log render on every branch
  const dialogs = (
    <>
      {apply.hostTokenDialog}
      {apply.gate && <GateModal gate={apply.gate} />}
    </>
  );
  const runView = (
    <>
      {apply.error && <div className="text-status-offline font-mono text-[11px]">{apply.error}</div>}
      {apply.applyingOf !== null && (
        <div className="space-y-1">
          <div className="flex items-baseline gap-2 text-[10px] tracking-wide uppercase">
            <span className="text-text-label">{apply.applyingOf}</span>
            {apply.finished && <span className={RUN_STATUS_TEXT[apply.finished]}>{apply.finished}</span>}
            {!apply.busy && (
              <button onClick={apply.dismiss} className="text-accent/80 hover:text-accent ml-auto normal-case">
                dismiss
              </button>
            )}
          </div>
          <pre
            ref={log}
            className="border-border-dim bg-bg-secondary text-text-primary max-h-56 overflow-auto rounded-md border p-3 font-mono text-xs whitespace-pre"
          />
        </div>
      )}
    </>
  );

  if (apply.readError) {
    return (
      <div className="shrink-0 space-y-2">
        <div className={WARN}>
          The pending state could not be read ({apply.readError}), so this panel cannot say whether anything is waiting
          on an apply. An empty panel here would be a guess.
        </div>
        {runView}
        {dialogs}
      </div>
    );
  }
  if (apply.seeded === false) {
    return (
      <div className="shrink-0 space-y-2">
        <div className={BAD}>
          The devenv eval seed failed, so every field below is a bare default and saving is refused.
        </div>
        {runView}
        {dialogs}
      </div>
    );
  }
  if (apply.rows.length === 0 && apply.applyingOf === null && apply.error === null) return dialogs;

  return (
    <div className="shrink-0 space-y-2">
      {apply.rows.length > 0 && (
        <div className={`${WARN} space-y-1.5`}>
          <div className="text-status-warning text-[10px] tracking-wide uppercase">saved, not applied</div>
          {apply.rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              busy={apply.busy}
              conflict={apply.rowConflict(row)}
              onRun={() => apply.run(row)}
              extra={
                apply.fleet !== null && FLEET_DRIFT_ROWS.has(row.id) ? <PendingChanges pending={apply.fleet} /> : null
              }
            />
          ))}
          {apply.failedApply !== null && <FailedApplyNotice finishedAt={apply.failedApply.finishedAt} />}
        </div>
      )}
      {runView}
      {dialogs}
    </div>
  );
}

function Row({
  row,
  busy,
  conflict,
  onRun,
  extra,
}: {
  row: ApplyRow;
  busy: boolean;
  conflict: string | null;
  onRun: () => void;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="text-text-label w-12 shrink-0 text-[10px] tracking-wide uppercase">{row.domain}</span>
      <span className="text-text-muted min-w-0 font-mono break-all">{row.detail}</span>
      <span className="text-status-warning/80 min-w-0">{row.cost}</span>
      {row.steps.length > 0 && (
        <button onClick={() => setOpen(!open)} className="text-accent/80 hover:text-accent shrink-0">
          {open ? '▾ steps' : `▸ ${row.steps.length} steps`}
        </button>
      )}
      <span className="ml-auto shrink-0">
        {row.action === null ? (
          // a class no run clears renders no button at all: a disabled one reads as "try later"
          <span className="text-text-label">no action applies this</span>
        ) : (
          <IconButton
            label={`Apply ${row.detail}`}
            onClick={onRun}
            disabled={busy || row.blockedBy !== null || conflict !== null}
            title={row.blockedBy ?? (conflict !== null ? `${conflict} is running` : undefined)}
            className={`rounded px-2 py-1 text-[11px] disabled:opacity-40 ${
              row.destructive
                ? 'bg-status-offline/20 text-status-offline hover:bg-status-offline/30'
                : 'bg-accent/20 text-accent hover:bg-accent/30'
            }`}
          >
            {row.blockedBy ??
              (busy ? 'applying…' : conflict !== null ? 'busy' : `${row.label}${row.destructive ? ' ⚠' : ''}`)}
          </IconButton>
        )}
      </span>
      {extra && <div className="w-full pl-12">{extra}</div>}
      {open && (
        <ol className="text-text-muted w-full space-y-0.5 pl-12">
          {row.steps.map((step, i) => (
            <li key={step.id} className="flex flex-wrap items-baseline gap-2">
              <span className="text-text-label w-4 shrink-0 font-mono">{i + 1}.</span>
              <span className="text-text-primary font-mono">{step.id}</span>
              <span>{step.label}</span>
              <span className="text-text-label min-w-0 text-[10px]">{step.why}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The next step after a failed fleet apply. It reads the run ledger, so it is still offered after a reload. */
function FailedApplyNotice({ finishedAt }: { finishedAt: number }) {
  const apply = useApplyStore();
  return (
    <div className={`${BAD} flex flex-wrap items-baseline gap-x-3 gap-y-1`}>
      <span className="min-w-0 flex-1">
        The last fleet apply failed {fmtAgo(finishedAt)} and the fleet is still out of sync. Read its log, then retry
        the apply above, or reset the fleet. Rebuild fleet nukes every VM and rebuilds it from the saved config. It
        ignores the apply plan and skips the iPXE re-bake and the bare-metal steps.
      </span>
      <FleetRebuildButton
        dirty={apply.dirtyDomain === 'fleet'}
        planesChange={apply.fleet?.severity === 'planes-change'}
      />
    </div>
  );
}
