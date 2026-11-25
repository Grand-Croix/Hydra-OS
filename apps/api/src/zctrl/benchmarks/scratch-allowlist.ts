import { ServerLifecycleStatus } from '@repo/database';
import { z } from 'zod';

export interface ScratchDiskId {
  serial: string | null;
  wwn: string | null;
}

export interface ScratchWipeEvidence {
  lifecycleStatus: ServerLifecycleStatus;
  latestReport: { actionType: string; result: string; recordedAt: Date; report: unknown } | null;
  latestDeploymentStart: Date | null;
}

export interface StoredWipeReport {
  jobId: string;
  actionType: string;
  result: string;
  report: unknown;
  receivedAt: Date;
}

export interface WipeJobTime {
  id: string;
  createdAt: Date;
}

export type ScratchAllowlistResult = { ok: true; allowlist: ScratchDiskId[] } | { ok: false; reason: string };

// Provision also wipes, but the tenant's OS install follows it, so only these leave a device blank in inventory.
const INVENTORY_WIPE_ACTIONS = new Set(['commission', 'deprovision']);
const SANITIZED_DISK_RESULTS = new Set(['pass', 'pass_crypto_erase']);

const identifier = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((value) => value || null);

const reportDisk = z.object({ serial: identifier, wwn: identifier, result: z.string().optional() });

const wipeReportSchema = z.object({
  disks: z.array(reportDisk).optional(),
  preserved_disks: z.array(reportDisk).optional(),
});

function tally(values: (string | null)[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function unique(value: string | null, counts: Map<string, number>): string | null {
  return value !== null && counts.get(value) === 1 ? value : null;
}

export function scratchAllowlist(evidence: ScratchWipeEvidence): ScratchAllowlistResult {
  if (evidence.lifecycleStatus !== ServerLifecycleStatus.INVENTORY) {
    return { ok: false, reason: 'the device is not in inventory' };
  }
  const report = evidence.latestReport;
  if (!report) {
    return { ok: false, reason: 'the device has no disk wipe report' };
  }
  if (Number.isNaN(report.recordedAt.getTime())) {
    return {
      ok: false,
      reason: 'the latest disk wipe report has no matching job on the hub; deprovision the device to wipe it again',
    };
  }
  if (report.result !== 'pass') {
    return { ok: false, reason: 'the latest disk wipe did not pass' };
  }
  if (!INVENTORY_WIPE_ACTIONS.has(report.actionType)) {
    return { ok: false, reason: `the latest disk wipe came from ${report.actionType}, not commission or deprovision` };
  }
  if (evidence.latestDeploymentStart && !(report.recordedAt.getTime() > evidence.latestDeploymentStart.getTime())) {
    return { ok: false, reason: 'the device was deployed after its latest disk wipe' };
  }
  const parsed = wipeReportSchema.safeParse(report.report);
  if (!parsed.success) {
    return { ok: false, reason: 'the latest disk wipe report is malformed' };
  }
  const disks = parsed.data.disks ?? [];
  const everyDisk = [...disks, ...(parsed.data.preserved_disks ?? [])];
  const serials = tally(everyDisk.map((disk) => disk.serial));
  const wwns = tally(everyDisk.map((disk) => disk.wwn));
  const allowlist = disks
    .filter((disk) => disk.result !== undefined && SANITIZED_DISK_RESULTS.has(disk.result))
    .map((disk) => ({ serial: unique(disk.serial, serials), wwn: unique(disk.wwn, wwns) }))
    .filter((id) => id.serial !== null || id.wwn !== null);
  if (allowlist.length === 0) {
    return { ok: false, reason: 'the latest disk wipe report lists no wiped disk with a unique serial or WWN' };
  }
  return { ok: true, allowlist };
}

// recordedAt is when the hub created the wipe job: the hub's clock, and never later than the wipe itself.
export function latestWipeReport(
  reports: StoredWipeReport[],
  jobTimes: WipeJobTime[],
): ScratchWipeEvidence['latestReport'] {
  const createdAt = new Map(jobTimes.map((job) => [job.id, job.createdAt]));
  let latest: ScratchWipeEvidence['latestReport'] = null;
  for (const report of reports) {
    const recordedAt = createdAt.get(report.jobId);
    if (recordedAt && (!latest || recordedAt.getTime() > latest.recordedAt.getTime())) {
      latest = { actionType: report.actionType, result: report.result, recordedAt, report: report.report };
    }
  }
  // receivedAt is the first receipt (reports upsert): an orphan received before the latest timed job is assumed older.
  // When multiple orphans pass the date check, pick the most recently received one.
  let orphan: StoredWipeReport | undefined;
  for (const report of reports) {
    if (createdAt.has(report.jobId)) continue;
    if (latest && report.receivedAt.getTime() < latest.recordedAt.getTime()) continue;
    if (!orphan || report.receivedAt.getTime() > orphan.receivedAt.getTime()) {
      orphan = report;
    }
  }
  if (orphan) {
    return {
      actionType: orphan.actionType,
      result: orphan.result,
      recordedAt: new Date(Number.NaN),
      report: orphan.report,
    };
  }
  return latest;
}
