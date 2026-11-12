import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Filter } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import type { ScannedDevice } from '@repo/api-client';

import { OnboardingAttemptPanel } from '@repo/domain-ui/components/onboarding-attempt-panel';
import { useNow } from '@repo/domain-ui/components/saga-step-timeline';
import { ZoneBootReadinessCard } from '@repo/domain-ui/components/zone-boot-readiness-card';
import { attemptState, type OnboardingState } from '@repo/domain-ui/hooks/onboarding-attempt';
import { diagnosticsKeys } from '@repo/domain-ui/hooks/use-diagnostics-api';
import { Button } from '@repo/ui/components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu';
import { useDocumentTitle } from '@repo/ui/hooks/use-document-title';

import { BOOT_CODE, bootCodeSpec, unwrapErrorMessage } from '@repo/utils';
import { z } from 'zod';
import { ServerCommissionIcon } from '~/components/server-commission-icon';
import { tsr } from '~/lib/api';
import { HubZoneOnboardingDiagnosticsProvider } from '~/lib/diagnostics-api';

import { hasCredentials } from './-commission/credentials-popover';
import { DevicesTable, type CredentialsPrompt } from './-commission/devices-table';
import {
  buildScanBody,
  CapabilitiesByKeySchema,
  CredentialsByKeySchema,
  deriveCommissioningStatus,
  deviceKey,
  effectiveSubnetSelection,
  EMPTY_CREDS,
  emptyScanLines,
  identityKey,
  ipxeTargetOverride,
  isActiveStatus,
  liveOsOverride,
  mergeDevices,
  readStored,
  sameBmc,
  ScansSchema,
  SECONDARY_FILTER_IDS,
  SECONDARY_FILTERS,
  storageFor,
  StringByKeySchema,
  toggleSubnet,
  upsertDevice,
  writeStored,
  type DeviceCredentials,
  type SecondaryFilterId,
} from './-commission/model';
import {
  commissionRowState,
  countByStage,
  isAttemptInFlight,
  scannedRowState,
  stageOf,
  type UnifiedRow,
} from './-commission/row-state';
import { ScanPanel } from './-commission/scan-panel';
import {
  parseCommissionSearch,
  parseFilterList,
  serializeFilterList,
  type CommissionSearch,
  type StageId,
} from './-commission/search';
import { StageStrip } from './-commission/stage-strip';
import { useCommissionProgress } from './-commission/use-commission-progress';
import { useEnrichAttempts, useZoneReadinessFindings } from './-commission/use-enrich-attempts';
import { useScan } from './-commission/use-scan';

export const Route = createFileRoute('/_app/dcim/zones/$zoneId/commission')({
  validateSearch: parseCommissionSearch,
  staticData: {
    breadcrumb: 'Commission',
    description: 'Scan management subnets and commission discovered devices',
    hideZoneHeader: true,
  },
  component: CommissionZoneRoute,
});

// older sessions stored the validated keys as a list; they read as validated now
const ValidatedSchema = z.union([StringByKeySchema, z.array(z.string())]);
function validatedRecord(stored: z.infer<typeof ValidatedSchema>, nowIso: string): Record<string, string> {
  return Array.isArray(stored) ? Object.fromEntries(stored.map((key) => [key, nowIso])) : stored;
}

function CommissionZoneRoute() {
  const { zoneId } = Route.useParams();
  return (
    <HubZoneOnboardingDiagnosticsProvider zoneId={zoneId}>
      <CommissionZonePage zoneId={zoneId} />
    </HubZoneOnboardingDiagnosticsProvider>
  );
}

function CommissionZonePage({ zoneId }: { zoneId: string }) {
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const setSearch = useCallback(
    (patch: Partial<CommissionSearch>) => {
      void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: true });
    },
    [navigate],
  );

  const { data: zoneData } = tsr.getZoneById.useQuery({
    queryKey: ['zone', zoneId],
    queryData: { params: { zoneId } },
  });
  const zone = zoneData?.status === 200 ? zoneData.body : null;
  useDocumentTitle(`${zone?.name ?? 'Zone'} - Commission`);

  const local = storageFor('local');
  const session = storageFor('session');
  const scansKey = `commissioning:scans:${zoneId}`;
  const credsKey = `commissioning:creds:${zoneId}`;
  const validatedKey = `commissioning:validated:${zoneId}`;
  const scannedKey = `commissioning:scanned:${zoneId}`;
  const scannedAtKey = `commissioning:scanned-at:${zoneId}`;
  const warningKey = `commissioning:warning:${zoneId}`;
  const manufacturerKey = `commissioning:manufacturers:${zoneId}`;
  const capabilitiesKey = `commissioning:capabilities:${zoneId}`;

  // credentials live in sessionStorage now and the enrich state comes from the server; older browsers still hold these
  useEffect(() => {
    for (const key of [credsKey, `commissioning:enrich-plans:${zoneId}`, `commissioning:enrich-started:${zoneId}`]) {
      local?.removeItem(key);
    }
  }, [local, credsKey, zoneId]);

  const [loadedAt] = useState(() => new Date().toISOString());
  const [devices, setDevices] = useState<ScannedDevice[]>(() => readStored(local, scansKey, ScansSchema, []));
  const [credsByKey, setCredsByKey] = useState<Record<string, DeviceCredentials>>(() =>
    readStored(session, credsKey, CredentialsByKeySchema, {}),
  );
  const [validatedAtByKey, setValidatedAtByKey] = useState<Record<string, string>>(() =>
    validatedRecord(readStored(local, validatedKey, ValidatedSchema, {}), loadedAt),
  );
  const [validatingKeys, setValidatingKeys] = useState<Set<string>>(new Set());
  const [startingKeys, setStartingKeys] = useState<Set<string>>(new Set());
  const [credsPrompt, setCredsPrompt] = useState<CredentialsPrompt | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [manufacturerByIdentity, setManufacturerByIdentity] = useState<Record<string, string>>(() =>
    readStored(local, manufacturerKey, StringByKeySchema, {}),
  );
  const [capabilitiesByIdentity, setCapabilitiesByIdentity] = useState<
    Record<string, { hasIpmi: boolean; hasRedfish: boolean }>
  >(() => readStored(local, capabilitiesKey, CapabilitiesByKeySchema, {}));

  const [customSubnet, setCustomSubnet] = useState('');
  const [selectedSubnets, setSelectedSubnets] = useState<string[] | null>(null);

  const createPrefixMutation = tsr.createPrefix.useMutation();
  const managementSubnetsQuery = tsr.listZoneManagementSubnets.useQuery({
    queryKey: ['commissioning-mgmt-subnets', zoneId],
    queryData: { params: { zoneId } },
  });
  const managementSubnets = useMemo(
    () => (managementSubnetsQuery.data?.status === 200 ? managementSubnetsQuery.data.body.subnets : []),
    [managementSubnetsQuery.data],
  );
  const enrichMutation = tsr.enrichCommissioningDevice.useMutation();
  const cancelEnrichMutation = tsr.cancelCommissioningEnrichment.useMutation();
  const { mutateAsync: refreshEnrichment } = tsr.refreshCommissioningEnrichment.useMutation();
  const validateMutation = tsr.validateCommissioning.useMutation();
  const commissionMutation = tsr.commissionDevices.useMutation();
  const acknowledgeMutation = tsr.acknowledgeCommissioning.useMutation();
  const cancelMutation = tsr.cancelCommissioning.useMutation();
  const retryMutation = tsr.retryCommissioning.useMutation();
  const retryStepMutation = tsr.retryCommissioningStep.useMutation();

  useEffect(() => writeStored(local, scansKey, devices), [local, scansKey, devices]);
  useEffect(() => writeStored(session, credsKey, credsByKey), [session, credsKey, credsByKey]);
  useEffect(() => writeStored(local, validatedKey, validatedAtByKey), [local, validatedKey, validatedAtByKey]);
  useEffect(
    () => writeStored(local, manufacturerKey, manufacturerByIdentity),
    [local, manufacturerKey, manufacturerByIdentity],
  );
  useEffect(
    () => writeStored(local, capabilitiesKey, capabilitiesByIdentity),
    [local, capabilitiesKey, capabilitiesByIdentity],
  );

  const {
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
  } = useScan({
    zoneId,
    warningKey,
    scannedKey,
    scannedAtKey,
    setDevices,
  });

  const scanSubnets = effectiveSubnetSelection(selectedSubnets, managementSubnets);

  const startSelectedScan = useCallback(() => {
    runScan(buildScanBody(scanSubnets, managementSubnets));
  }, [scanSubnets, managementSubnets, runScan]);

  const addManagementSubnet = useCallback(async () => {
    const subnet = customSubnet.trim();
    if (!subnet) return;
    try {
      const res = await createPrefixMutation.mutateAsync({
        body: { prefix: subnet, role: 'MANAGEMENT', zoneId, status: 'ACTIVE' },
      });
      if (res.status === 201) {
        toast.success(`Added management subnet ${res.body.prefix}`);
        setCustomSubnet('');
        const prefix = res.body.prefix;
        setSelectedSubnets((prev) => (prev === null || prev.includes(prefix) ? prev : [...prev, prefix]));
        void queryClient.invalidateQueries({ queryKey: ['commissioning-mgmt-subnets', zoneId] });
      } else {
        toast.error(unwrapErrorMessage(res, 'Failed to add management subnet'));
      }
    } catch (err) {
      toast.error(unwrapErrorMessage(err, 'Failed to add management subnet'));
    }
  }, [customSubnet, zoneId, createPrefixMutation, queryClient]);

  const scanDisabledReason =
    managementSubnets.length === 0
      ? 'Add a management subnet first'
      : scanSubnets.length === 0
        ? 'Select at least one subnet to scan'
        : undefined;
  const isCommitting = commissionMutation.isPending;

  const { progressItems, refetchProgress } = useCommissionProgress(zoneId);
  const attempts = useEnrichAttempts(zoneId);
  const findings = useZoneReadinessFindings(zoneId);
  const blockingCode = findings.find((finding) => finding.severity === 'error')?.code ?? null;

  const live =
    attempts.anyOpen ||
    startingKeys.size > 0 ||
    progressItems.some((item) => isActiveStatus(deriveCommissioningStatus(item, Date.now())));
  const now = useNow(live);

  const getCreds = useCallback((key: string): DeviceCredentials => credsByKey[key] ?? EMPTY_CREDS, [credsByKey]);
  const setCred = useCallback((key: string, patch: Partial<DeviceCredentials>) => {
    setCredsByKey((prev) => ({ ...prev, [key]: { ...EMPTY_CREDS, ...prev[key], ...patch } }));
    setValidatedAtByKey((prev) => {
      if (!(key in prev)) return prev;
      const { [key]: _removed, ...rest } = prev;
      return rest;
    });
  }, []);
  const setValidatedAt = useCallback((key: string, at: string | null) => {
    setValidatedAtByKey((prev) => {
      if (at === null) {
        if (!(key in prev)) return prev;
        const { [key]: _removed, ...rest } = prev;
        return rest;
      }
      return prev[key] === at ? prev : { ...prev, [key]: at };
    });
  }, []);

  useEffect(() => {
    setManufacturerByIdentity((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const d of devices) {
        if (!d.manufacturer) continue;
        const id = identityKey(d.bmcMac || getCreds(deviceKey(d)).bmcMac, d.bmcIp);
        if (id && next[id] !== d.manufacturer) {
          next[id] = d.manufacturer;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [devices, getCreds]);

  useEffect(() => {
    setCapabilitiesByIdentity((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const d of devices) {
        const id = identityKey(d.bmcMac || getCreds(deviceKey(d)).bmcMac, d.bmcIp);
        if (!id) continue;
        const existing = next[id];
        if (!existing || existing.hasIpmi !== d.hasIpmi || existing.hasRedfish !== d.hasRedfish) {
          next[id] = { hasIpmi: d.hasIpmi, hasRedfish: d.hasRedfish };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [devices, getCreds]);

  const scannedBmc = useCallback(
    (d: ScannedDevice) => ({ bmcMac: d.bmcMac || getCreds(deviceKey(d)).bmcMac, bmcIp: d.bmcIp }),
    [getCreds],
  );
  const scannedDevices = useMemo(
    () => devices.filter((d) => !progressItems.some((item) => sameBmc(scannedBmc(d), item))),
    [devices, scannedBmc, progressItems],
  );

  const { rows, attemptStateById } = useMemo(() => {
    const states = new Map<string, { state: OnboardingState; device: ScannedDevice }>();
    const scanned: UnifiedRow[] = scannedDevices.map((device) => {
      const key = deviceKey(device);
      const attempt = attempts.attemptFor(key);
      let state: OnboardingState | null = null;
      if (attempt !== null) {
        state = attemptState({
          job: attempt.job,
          events: attempt.events,
          findings,
          now,
          enriched: device.enrichmentRead === 'ok' ? device.enriched : null,
          unreadablePolls: attempts.unreadablePolls,
        });
        states.set(attempt.jobId, { state, device });
      } else if (startingKeys.has(key)) {
        state = { kind: 'starting' };
      }
      return {
        kind: 'scanned',
        key,
        device,
        attemptId: attempt?.jobId ?? null,
        state: scannedRowState({
          device,
          attempt: state,
          attemptEndedAt: attempt?.job?.completedAt ?? null,
          validatedAt: validatedAtByKey[key] ?? null,
          scannedAt: scannedAt ?? loadedAt,
        }),
      };
    });
    const progress: UnifiedRow[] = [...progressItems]
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map((item) => {
        const status = deriveCommissioningStatus(item, now);
        return { kind: 'progress', key: item.deviceId, item, status, state: commissionRowState(item, status) };
      });
    return { rows: [...scanned, ...progress], attemptStateById: states };
  }, [scannedDevices, progressItems, attempts, findings, now, startingKeys, validatedAtByKey, scannedAt, loadedAt]);

  const openAttempt = useCallback((jobId: string) => setSearch({ attempt: jobId }), [setSearch]);

  // toasts follow a transition seen in this session: an attempt that loads already settled says nothing
  const attemptInFlight = useRef(new Map<string, boolean>());
  // the cancel call already toasted its own answer, so the stop it caused says nothing more
  const cancelledJobIds = useRef(new Set<string>());
  useEffect(() => {
    for (const [jobId, { state, device }] of attemptStateById) {
      const inFlight = isAttemptInFlight(state);
      const wasInFlight = attemptInFlight.current.get(jobId);
      attemptInFlight.current.set(jobId, inFlight);
      if (wasInFlight !== true || inFlight) continue;
      const details = { label: 'Show details', onClick: () => openAttempt(jobId) };
      switch (state.kind) {
        case 'succeeded':
          if (state.warning === null) {
            toast.success(`Discovery facts arrived for ${device.bmcIp}`);
            if (search.attempt === jobId) setSearch({ attempt: undefined });
          } else {
            toast.warning(
              `Discovery facts arrived for ${device.bmcIp}. The live OS did not reach the bridge: ${state.warning.code}`,
              { action: details },
            );
          }
          break;
        case 'failed':
          toast.error(
            `Enrichment failed: ${state.code === null ? state.message : `${state.code} ${bootCodeSpec(state.code).title}`}`,
            { action: details },
          );
          break;
        case 'gaveUp':
          toast.error(
            `Enrichment failed: ${BOOT_CODE.imageDownloadFailed} ${bootCodeSpec(BOOT_CODE.imageDownloadFailed).title}`,
            {
              action: details,
            },
          );
          break;
        case 'stopped':
          if (!cancelledJobIds.current.has(jobId)) toast.warning(state.message, { action: details });
          break;
        case 'unknown':
          break;
      }
    }
  }, [attemptStateById, openAttempt, search.attempt, setSearch]);

  // the job settling says the saga ended; the facts themselves come from the pending store, read once per settled job
  const devicesRef = useRef(devices);
  devicesRef.current = devices;
  const refreshedJobs = useRef(new Set<string>());
  const settledJobIds = useMemo(
    () =>
      [...attempts.byJobId.values()]
        .filter((attempt) => attempt.job !== null && attempt.job.completedAt !== null)
        .map((attempt) => attempt.jobId)
        .sort()
        .join(','),
    [attempts.byJobId],
  );
  useEffect(() => {
    const fresh = settledJobIds.split(',').filter((id) => id !== '' && !refreshedJobs.current.has(id));
    if (fresh.length === 0) return;
    for (const id of fresh) refreshedJobs.current.add(id);
    const targets = devicesRef.current.filter((d) => !d.enriched);
    if (targets.length === 0) return;
    refreshEnrichment({ params: { zoneId }, body: { devices: targets } })
      .then((res) => {
        if (res.status === 200) setDevices((prev) => mergeDevices(prev, res.body.devices));
      })
      .catch((err: unknown) => console.error('[commission] enrichment refresh failed:', err));
  }, [settledJobIds, zoneId, refreshEnrichment]);

  const buildPayload = useCallback(
    (d: ScannedDevice) => {
      const c = getCreds(deviceKey(d));
      return {
        id: deviceKey(d),
        bmcMac: c.bmcMac || d.bmcMac,
        bmcIp: d.bmcIp,
        bmcUsername: c.bmcUsername,
        bmcPassword: c.bmcPassword,
        nicMac: d.nicMac || undefined,
        nicIp: d.nicIp || undefined,
        osIp: c.osIp || undefined,
        serial: d.serial || undefined,
        liveOs: liveOsOverride(c),
        ipxeBuildTarget: ipxeTargetOverride(c),
        purgeTtys: c.purgeTtys,
        bootDevice: c.bootDevice,
        internalNamePrefix: c.internalNamePrefix,
        enriched: d.enriched,
      };
    },
    [getCreds],
  );

  const requireCreds = (key: string, action: string): DeviceCredentials | null => {
    const c = getCreds(key);
    if (hasCredentials(c)) return c;
    setCredsPrompt({ key, message: `Enter BMC username and password before ${action}` });
    return null;
  };

  const handleEnrich = async (d: ScannedDevice) => {
    const key = deviceKey(d);
    const c = requireCreds(key, 'enriching');
    if (c === null) return;
    setStartingKeys((prev) => new Set(prev).add(key));
    try {
      const res = await enrichMutation.mutateAsync({
        params: { zoneId },
        body: { bmcIp: d.bmcIp, bmcUsername: c.bmcUsername, bmcPassword: c.bmcPassword, liveOs: liveOsOverride(c) },
      });
      if (res.status === 200) {
        const jobId = res.body.planId;
        attempts.start(key, jobId);
        void queryClient.invalidateQueries({ queryKey: diagnosticsKeys.zoneAttempts(zoneId) });
        if (search.attempt === undefined) openAttempt(jobId);
        toast.success('Enrichment started — the device will reboot into discovery', {
          action: { label: 'Show progress', onClick: () => openAttempt(jobId) },
        });
      } else {
        toast.error(unwrapErrorMessage(res, 'Failed to start enrichment'));
      }
    } catch (err) {
      toast.error(unwrapErrorMessage(err, 'Failed to start enrichment'));
    } finally {
      setStartingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleCancelEnrich = async (d: ScannedDevice) => {
    const attempt = attempts.attemptFor(deviceKey(d));
    if (attempt === null) return;
    cancelledJobIds.current.add(attempt.jobId);
    try {
      const res = await cancelEnrichMutation.mutateAsync({ params: { zoneId, planId: attempt.jobId }, body: {} });
      if (res.status === 200) toast[res.body.success ? 'success' : 'error'](res.body.message);
      else toast.error(unwrapErrorMessage(res, 'Failed to cancel enrichment'));
    } catch (err) {
      toast.error(unwrapErrorMessage(err, 'Failed to cancel enrichment'));
    }
    void queryClient.invalidateQueries({ queryKey: diagnosticsKeys.zoneAttempts(zoneId) });
    void queryClient.invalidateQueries({ queryKey: diagnosticsKeys.jobEvents(attempt.jobId) });
  };

  const handleValidate = async (d: ScannedDevice) => {
    const key = deviceKey(d);
    if (requireCreds(key, 'validating') === null) return;
    setValidatingKeys((prev) => new Set(prev).add(key));
    try {
      const res = await validateMutation.mutateAsync({ params: { zoneId }, body: { devices: [buildPayload(d)] } });
      if (res.status === 200) {
        if (res.body.successfulTests > 0) {
          toast.success('Validation passed — device is ready to commission');
          setValidatedAt(key, new Date().toISOString());
        } else {
          toast.error(res.body.ipmiTestResults[0]?.message ?? 'Validation failed');
        }
      }
    } catch (err) {
      toast.error(unwrapErrorMessage(err, 'Validation failed'));
    } finally {
      setValidatingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleCommission = async (d: ScannedDevice) => {
    const key = deviceKey(d);
    if (requireCreds(key, 'commissioning') === null) return;
    try {
      const res = await commissionMutation.mutateAsync({ params: { zoneId }, body: { devices: [buildPayload(d)] } });
      if (res.status === 200 && res.body.success) {
        toast.success(res.body.message);
        setDevices((prev) => prev.filter((x) => deviceKey(x) !== key));
        setValidatedAt(key, null);
        refetchProgress();
      } else if (res.status === 200) {
        toast.error(res.body.failedDevices?.[0]?.error ?? res.body.message);
      }
    } catch (err) {
      toast.error(unwrapErrorMessage(err, 'Commissioning failed'));
    }
  };

  const findSavedCreds = (item: { bmcMac: string | null; nicMac: string | null; bmcIp: string | null }) =>
    [item.bmcMac, item.nicMac, item.bmcIp]
      .map((k) => (k ? getCreds(k) : null))
      .find((c) => c !== null && (c.bmcUsername || c.bmcPassword)) ?? null;

  const progressActions = {
    acknowledge: async (deviceId: string) => {
      const item = progressItems.find((p) => p.deviceId === deviceId);
      const res = await acknowledgeMutation.mutateAsync({ params: { zoneId, deviceId }, body: {} });
      if (res.status === 200) toast[res.body.success ? 'success' : 'error'](res.body.message);
      if (item && res.status === 200 && res.body.success) {
        const keys = new Set(devices.filter((d) => sameBmc(scannedBmc(d), item)).map(deviceKey));
        setDevices((prev) => prev.filter((d) => !keys.has(deviceKey(d))));
        for (const key of keys) setValidatedAt(key, null);
      }
      refetchProgress();
    },
    cancel: async (deviceId: string) => {
      const item = progressItems.find((p) => p.deviceId === deviceId);
      const res = await cancelMutation.mutateAsync({ params: { zoneId, deviceId }, body: {} });
      if (res.status === 200) toast[res.body.success ? 'success' : 'error'](res.body.message);
      if (item && res.status === 200 && res.body.success) {
        const caps = capabilitiesByIdentity[identityKey(item.bmcMac, item.bmcIp)];
        const restored: ScannedDevice = {
          id: null,
          bmcMac: item.bmcMac ?? '',
          bmcIp: item.bmcIp ?? '',
          nicMac: item.nicMac ?? '',
          nicIp: item.nicIp ?? '',
          hasIpmi: caps?.hasIpmi ?? false,
          hasRedfish: caps?.hasRedfish ?? false,
          serial: item.serial ?? '',
          boardSerial: '',
          chassisSerial: '',
          manufacturer: manufacturerByIdentity[identityKey(item.bmcMac, item.bmcIp)] ?? '',
          enriched: true,
          enrichmentRead: 'unavailable',
          commissioningStatus: 'Detected',
        };
        const key = deviceKey(restored);
        const creds = findSavedCreds(item);
        if (creds) setCred(key, creds);
        setDevices((prev) => upsertDevice(prev, restored));
        setValidatedAt(key, new Date().toISOString());
      }
      refetchProgress();
    },
    retry: async (deviceId: string) => {
      const item = progressItems.find((p) => p.deviceId === deviceId);
      if (!item) return;
      const creds = findSavedCreds(item);
      if (!creds?.bmcUsername || !creds?.bmcPassword) {
        toast.error('No saved BMC credentials for this device — Cancel and commission it again.');
        return;
      }
      const bmcMac = item.bmcMac || creds.bmcMac;
      if (!bmcMac) {
        toast.error('No BMC MAC for this device — Cancel and re-scan before commissioning again.');
        return;
      }
      const res = await retryMutation.mutateAsync({
        params: { zoneId, deviceId },
        body: {
          device: {
            bmcMac,
            bmcIp: item.bmcIp ?? '',
            bmcUsername: creds.bmcUsername,
            bmcPassword: creds.bmcPassword,
            nicMac: item.nicMac ?? undefined,
            nicIp: item.nicIp ?? undefined,
            osIp: creds.osIp || undefined,
            serial: item.serial ?? undefined,
            liveOs: liveOsOverride(creds),
            ipxeBuildTarget: ipxeTargetOverride(creds),
            purgeTtys: creds.purgeTtys,
            bootDevice: creds.bootDevice,
          },
        },
      });
      if (res.status === 200) toast[res.body.success ? 'success' : 'error'](res.body.message);
      refetchProgress();
    },
    retryStep: async (deviceId: string) => {
      try {
        const res = await retryStepMutation.mutateAsync({ params: { zoneId, deviceId }, body: {} });
        if (res.status === 200) toast[res.body.success ? 'success' : 'error'](res.body.message);
      } catch (err) {
        toast.error(unwrapErrorMessage(err, 'Failed to retry step'));
      }
      refetchProgress();
    },
  };

  const counts = useMemo(() => countByStage(rows), [rows]);
  const activeFilters = parseFilterList(search.filter);
  const visibleRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (search.stage === undefined || stageOf(row.state) === search.stage) &&
          activeFilters.every((id) => {
            const filter = SECONDARY_FILTERS[id];
            return row.kind === 'scanned'
              ? filter.scanned(row.device, hasCredentials(getCreds(row.key)))
              : filter.progress();
          }),
      ),
    [rows, search.stage, activeFilters, getCreds],
  );

  const toggleStage = (stage: StageId) => setSearch({ stage: search.stage === stage ? undefined : stage });
  const toggleFilter = (id: SecondaryFilterId) =>
    setSearch({
      filter: serializeFilterList(
        activeFilters.includes(id) ? activeFilters.filter((other) => other !== id) : [...activeFilters, id],
      ),
    });

  const isExpanded = (row: UnifiedRow) =>
    expandedKeys.has(row.key) || (row.kind === 'scanned' && row.attemptId !== null && row.attemptId === search.attempt);
  const toggleExpand = (row: UnifiedRow) => {
    if (row.kind === 'scanned' && row.attemptId !== null) {
      if (search.attempt === row.attemptId) {
        setSearch({ attempt: undefined });
        setExpandedKeys((prev) => {
          const next = new Set(prev);
          next.delete(row.key);
          return next;
        });
      } else {
        openAttempt(row.attemptId);
      }
      return;
    }
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(row.key)) next.delete(row.key);
      else next.add(row.key);
      return next;
    });
  };

  const orphanAttempt =
    search.attempt !== undefined && !rows.some((row) => row.kind === 'scanned' && row.attemptId === search.attempt)
      ? search.attempt
      : null;

  return (
    <div className="space-y-6">
      <StageStrip counts={counts} active={search.stage} onToggle={toggleStage} />
      <ZoneBootReadinessCard zoneId={zoneId} />
      <ScanPanel
        managementSubnets={managementSubnets}
        scanSubnets={scanSubnets}
        onToggleSubnet={(subnet) => setSelectedSubnets(toggleSubnet(selectedSubnets, managementSubnets, subnet))}
        onScan={startSelectedScan}
        scanDisabledReason={scanDisabledReason}
        scanInProgress={scanInProgress}
        customSubnet={customSubnet}
        onCustomSubnetChange={setCustomSubnet}
        onAddSubnet={addManagementSubnet}
        addPending={createPrefixMutation.isPending}
        run={run}
        progress={progress}
        summary={summary}
        scanError={scanError}
        hasScannedRows={scannedDevices.length > 0}
        onRescanSubnet={rescanSubnet}
        onAbandon={abandonScan}
      />
      <Card>
        <CardHeader className="flex flex-row items-start justify-between space-y-0">
          <div className="space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              <ServerCommissionIcon className="h-5 w-5" />
              Devices
            </CardTitle>
            <CardDescription>Enter BMC credentials, enrich, validate, then commission.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-xs">
              {visibleRows.length} of {rows.length} devices
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" aria-label="Filter devices">
                  <Filter className="mr-1 h-3.5 w-3.5" />
                  Filters
                  {activeFilters.length > 0 && <span className="ml-1 tabular-nums">{activeFilters.length}</span>}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {SECONDARY_FILTER_IDS.map((id) => (
                  <DropdownMenuCheckboxItem
                    key={id}
                    checked={activeFilters.includes(id)}
                    onCheckedChange={() => toggleFilter(id)}
                  >
                    {SECONDARY_FILTERS[id].label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {!scanError && scanWarning && (
            <div className="rounded-md bg-amber-500/10 p-4 text-sm whitespace-pre-line text-amber-700 dark:text-amber-400">
              {scanWarning}
            </div>
          )}

          {(rows.length > 0 || (scanDone && scanError === null)) && (
            <DevicesTable
              zoneId={zoneId}
              rows={visibleRows}
              totalRows={rows.length}
              scanEmptyLines={emptyScanLines(summary)}
              now={now}
              findings={findings}
              blockingCode={blockingCode}
              getCreds={getCreds}
              setCred={setCred}
              credsPrompt={credsPrompt}
              onDismissCredsPrompt={() => setCredsPrompt(null)}
              validatingKeys={validatingKeys}
              manufacturerByIdentity={manufacturerByIdentity}
              isExpanded={isExpanded}
              onToggleExpand={toggleExpand}
              scannedActions={{
                enrich: handleEnrich,
                cancelEnrich: handleCancelEnrich,
                retryEnrich: handleEnrich,
                validate: handleValidate,
                commission: handleCommission,
              }}
              progressActions={progressActions}
              busy={isCommitting}
            />
          )}

          {orphanAttempt !== null && (
            <section className="border-border rounded-md border p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-medium">Attempt</h3>
                <Button variant="ghost" size="sm" onClick={() => setSearch({ attempt: undefined })}>
                  Close
                </Button>
              </div>
              <OnboardingAttemptPanel zoneId={zoneId} jobId={orphanAttempt} candidateMacs={[]} findings={findings} />
            </section>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
