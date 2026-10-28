import { useCallback, useEffect, useState } from 'react';

import type { CommissioningScanProgress, ScannedDevice } from '@repo/api-client';

import { unwrapErrorMessage } from '@repo/utils';
import { z } from 'zod';
import { tsr } from '~/lib/api';

import {
  IsoOrNullSchema,
  partialScanFromSubnets,
  PartialScanSchema,
  partialScanWarning,
  readStored,
  replaceDevicesInSubnets,
  SCAN_POLL_INTERVAL_MS,
  ScanRunSchema,
  ScanSummarySchema,
  storageFor,
  writeStored,
  type PartialScan,
  type ScanRun,
  type ScanSummary,
} from './model';

export function useScan({
  zoneId,
  warningKey,
  scannedKey,
  scannedAtKey,
  setDevices,
}: {
  zoneId: string;
  warningKey: string;
  scannedKey: string;
  scannedAtKey: string;
  setDevices: (update: (current: ScannedDevice[]) => ScannedDevice[]) => void;
}) {
  const local = storageFor('local');
  const session = storageFor('session');
  const runKey = `commissioning:scan-run:${zoneId}`;
  const summaryKey = `commissioning:scan-summary:${zoneId}`;
  const [run, setRun] = useState<ScanRun | null>(() => readStored(session, runKey, ScanRunSchema.nullable(), null));
  const [summary, setSummary] = useState<ScanSummary | null>(() =>
    readStored(local, summaryKey, ScanSummarySchema.nullable(), null),
  );
  const [scanError, setScanError] = useState<string | null>(null);
  const [partialScan, setPartialScan] = useState<PartialScan | null>(() =>
    readStored(local, warningKey, PartialScanSchema.nullable(), null),
  );
  // a run stored by this tab is still scanning, whatever an earlier scan left in the finished flag
  const [scanFinished, setScanFinished] = useState<boolean>(
    () => run === null && readStored(local, scannedKey, z.boolean(), false),
  );
  const [scannedAt, setScannedAt] = useState<string | null>(() =>
    readStored(local, scannedAtKey, IsoOrNullSchema, null),
  );

  const scanMutation = tsr.scanZoneManagementSubnets.useMutation();

  useEffect(() => {
    if (scanFinished) writeStored(local, scannedKey, true);
  }, [local, scannedKey, scanFinished]);
  useEffect(() => writeStored(local, warningKey, partialScan), [local, warningKey, partialScan]);
  useEffect(() => writeStored(local, scannedAtKey, scannedAt), [local, scannedAtKey, scannedAt]);
  useEffect(() => writeStored(session, runKey, run), [session, runKey, run]);
  useEffect(() => writeStored(local, summaryKey, summary), [local, summaryKey, summary]);

  const runScan = useCallback(
    (body: { subnets?: string[] }) => {
      setScanError(null);
      setPartialScan(null);
      setScanFinished(false);
      setRun(null);
      scanMutation
        .mutateAsync({ params: { zoneId }, body })
        .then((res) => {
          if (res.status === 200) {
            setRun({ sessionId: res.body.sessionId, subnets: res.body.subnets, startedAt: new Date().toISOString() });
          } else {
            setScanError(unwrapErrorMessage(res, 'Failed to start scan'));
          }
        })
        .catch((err: unknown) => setScanError(unwrapErrorMessage(err, 'Failed to start scan')));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoneId],
  );

  const scanDone = scanFinished || scanError !== null;
  // Gate buttons/spinner on this — not !scanDone (would wedge them disabled forever) and not the run alone (nulled before the POST resolves; a double-click could start overlapping scans).
  const scanInProgress = scanMutation.isPending || (run !== null && !scanDone);

  const scanPoll = tsr.pollCommissioningScan.useQuery({
    queryKey: ['commissioning-scan', zoneId, run?.sessionId ?? null],
    queryData: { params: { zoneId, sessionId: run?.sessionId ?? '' } },
    enabled: run !== null && !scanDone,
    refetchInterval: scanDone ? false : SCAN_POLL_INTERVAL_MS,
  });

  useEffect(() => {
    if (run === null) return;
    if (scanPoll.isError) {
      setScanError(unwrapErrorMessage(scanPoll.error, 'Scan polling failed'));
      return;
    }
    if (!scanPoll.data) return;
    if (scanPoll.data.status !== 200) {
      setScanError(`Scan polling failed (HTTP ${scanPoll.data.status})`);
      return;
    }
    const body = scanPoll.data.body;
    if (body.status === 'complete') {
      const result = body.result;
      const finishedAt = new Date().toISOString();
      if (result !== undefined) {
        setDevices((current) => replaceDevicesInSubnets(current, run.subnets, result.devices));
        setPartialScan(partialScanFromSubnets(result.subnets));
        setSummary({
          startedAt: run.startedAt,
          finishedAt,
          durationMs: Date.parse(finishedAt) - Date.parse(run.startedAt),
          subnetsTotal: result.subnetsTotal,
          hostsTotal: result.hostsTotal,
          knownDevices: result.knownDevices,
          newDevices: result.devices.length,
          subnets: result.subnets,
        });
      }
      setScannedAt(finishedAt);
      setScanFinished(true);
      setRun(null);
    }
  }, [run, scanPoll.data, scanPoll.isError, scanPoll.error, setDevices]);

  const progress: CommissioningScanProgress | null =
    run !== null && scanPoll.data?.status === 200 && scanPoll.data.body.status === 'pending'
      ? (scanPoll.data.body.progress ?? null)
      : null;

  const rescanSubnet = useCallback((subnet: string) => runScan({ subnets: [subnet] }), [runScan]);
  // the hub keeps running the abandoned session; this tab only stops waiting for it
  const abandonScan = useCallback(() => setRun(null), []);

  const scanWarning = partialScan === null ? null : partialScanWarning(partialScan);

  return {
    run,
    progress,
    summary,
    scanError,
    scanWarning,
    scanDone,
    scanInProgress,
    scannedAt,
    runScan,
    rescanSubnet,
    abandonScan,
  };
}
