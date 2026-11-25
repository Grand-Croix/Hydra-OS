import {
  EMPTY_BOOT_HANDOFF,
  type BootReadinessFinding,
  type CommissioningBootTrailResponse,
  type LifecycleJobEvent,
  type LifecycleJobSummary,
} from '@repo/api-client';
import { BOOT_CODES, SAGA_PLAN_STEP_NAME } from '@repo/utils';
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { BOOT_TRAIL_POLL_MS, OPEN_JOB_POLL_MS, STEP_EVENTS_POLL_MS } from '../../hooks/poll-intervals';
import type { DiagnosticsApi } from '../../hooks/use-diagnostics-api';
import { fakeDiagnosticsApi, pageOf, renderWithDiagnostics } from '../../test/diagnostics-harness';
import {
  decidedFinding,
  flavorReasonLabel,
  handoffEvidence,
  OnboardingAttemptPanel,
  TRAIL_FORBIDDEN_MESSAGE,
  TRAIL_UNAVAILABLE_MESSAGE,
  type OnboardingAttemptPanelProps,
} from '../onboarding-attempt-panel';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ZONE = '44444444-4444-4444-8444-444444444444';
const PREFIX = '33333333-3333-4333-8333-333333333333';
const JOB = '9f2c0000-0000-4000-8000-000000000001';
const NEWER_JOB = '9f2c0000-0000-4000-8000-000000000002';
const MAC = '3c:ec:ef:aa:bb:cc';
const OTHER_MAC = '3c:ec:ef:aa:bb:cd';
const STARTED_AT = '2026-09-22T14:02:00.000Z';
const STARTED_MS = Date.parse(STARTED_AT);
const NOW_MS = STARTED_MS + 60_000;

const job = (over: Partial<LifecycleJobSummary> = {}): LifecycleJobSummary => ({
  id: JOB,
  jobType: 'Enrichment',
  phase: 'RUNNING',
  deviceId: null,
  deploymentId: null,
  source: 'manual',
  performedBy: null,
  error: null,
  createdAt: STARTED_AT,
  completedAt: null,
  ...over,
});

const event = (over: Partial<LifecycleJobEvent> = {}): LifecycleJobEvent => ({
  id: 'e-1',
  sagaName: 'enrich_via_pxe',
  stepName: 'wait_for_dhcp_offer',
  operation: 'Wait for a DHCP request',
  eventType: 'job_started',
  status: 'running',
  result: null,
  error: null,
  attempt: 0,
  deadlineAtMs: null,
  warning: null,
  occurredAt: '2026-09-22T14:02:30.000Z',
  recordedAt: '2026-09-22T14:02:30.000Z',
  origin: 'bridge',
  ...over,
});

const trail = (over: Partial<CommissioningBootTrailResponse['trail']> = {}): CommissioningBootTrailResponse => ({
  zoneId: ZONE,
  bmcIp: '10.99.1.22',
  pxeMac: MAC,
  pxeMacSource: 'marker',
  candidateMacs: [OTHER_MAC],
  trail: {
    pxe: null,
    chainReached: false,
    chainAtMs: null,
    chainDeviceMismatch: false,
    readError: null,
    handoff: EMPTY_BOOT_HANDOFF,
    ...over,
  },
  bootExpected: { expected: true, since: STARTED_AT, reason: 'active-job' },
  evaluated: { bootTrail: true, gateway: false },
  readAt: new Date().toISOString(),
});

const gatewayless: BootReadinessFinding = {
  code: 'PXE-117',
  severity: 'error',
  message: 'Prefix 192.168.200.0/24 has no gateway.',
  source: 'hub-prefix',
  prefixId: PREFIX,
};

const excluded: BootReadinessFinding = {
  code: 'PXE-104',
  severity: 'error',
  message: `Prefix 10.99.1.0/24 allows 3 MACs; ${MAC} is not one of them.`,
  source: 'hub-prefix',
  prefixId: PREFIX,
};

const listJobs = vi.fn<DiagnosticsApi['listJobs']>();
const jobEvents = vi.fn<DiagnosticsApi['jobEvents']>();
const zoneBootTrail = vi.fn<NonNullable<DiagnosticsApi['zoneBootTrail']>>();

function renderPanel(
  props: Partial<OnboardingAttemptPanelProps> = {},
  overrides: Partial<DiagnosticsApi> = {},
  queryClient?: QueryClient,
) {
  return renderWithDiagnostics(
    <OnboardingAttemptPanel zoneId={ZONE} jobId={JOB} candidateMacs={[MAC, OTHER_MAC]} findings={[]} {...props} />,
    fakeDiagnosticsApi({ listJobs, jobEvents, zoneBootTrail, ...overrides }),
    queryClient,
  );
}

function arrange(summary: LifecycleJobSummary, events: LifecycleJobEvent[], read = trail()) {
  listJobs.mockResolvedValue(pageOf([summary]));
  jobEvents.mockResolvedValue({ data: events, meta: { truncated: false, cap: 500 } });
  zoneBootTrail.mockResolvedValue(read);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  listJobs.mockReset();
  jobEvents.mockReset();
  zoneBootTrail.mockReset();
});

describe('handoffEvidence', () => {
  it('states what the zone controller saw with each retention window', () => {
    const lines = handoffEvidence(
      trail({
        pxe: { outcome: 'offered', atMs: STARTED_MS + 40_000 },
        chainReached: true,
        chainAtMs: STARTED_MS + 55_000,
        handoff: {
          flavor: 'light',
          flavorReason: 'tag',
          kernelNetwork: 'dhcp-fallback',
          kernelIp: null,
          imagesFetchedAt: STARTED_MS + 60_000,
          isoFetchedAt: STARTED_MS + 70_000,
          liveContactAt: null,
          chainGaveUpAt: null,
        },
      }),
    );
    expect(lines[0]).toMatch(/^marker offered at .+ · PXE decisions are kept 7 days$/);
    expect(lines[1]).toMatch(
      /^boot script fetched at .+ · served the light image \(device tag\) · kernel network DHCP fallback · chain hits are kept 24 hours$/,
    );
    expect(lines[2]).toMatch(/^images fetched at /);
    expect(lines[3]).toMatch(/^ISO fetched at /);
    expect(lines[4]).toBe('no contact seen · handoff markers are kept 24 hours');
  });

  it('says what was not seen and names the give-up', () => {
    const lines = handoffEvidence(trail({ handoff: { ...EMPTY_BOOT_HANDOFF, chainGaveUpAt: STARTED_MS + 90_000 } }));
    expect(lines[0]).toBe(
      `No PXE request from ${MAC} has reached the zone controller in this window · PXE decisions are kept 7 days`,
    );
    expect(lines[1]).toBe('The boot script was not fetched · chain hits are kept 24 hours');
    expect(lines[2]).toMatch(/^iPXE gave up fetching the boot script at /);
    expect(lines.slice(3)).toEqual([
      'no image fetch seen',
      'no ISO fetch seen',
      'no contact seen · handoff markers are kept 24 hours',
    ]);
  });

  it('reports an unreadable trail as one line', () => {
    expect(handoffEvidence(trail({ chainReached: null, readError: 'ECONNREFUSED' }))).toEqual([
      'The boot trail could not be read: ECONNREFUSED.',
    ]);
  });
});

describe('flavorReasonLabel', () => {
  it.each([
    ['server', 'server live OS'],
    ['commission', 'chosen at commission'],
    ['zone', 'zone live OS'],
    ['platform', 'platform default'],
    ['default', 'built-in default'],
    ['placeholder', 'no hub record'],
    ['single-flavor', 'only image synced'],
    ['enrich-override', 'enrich choice'],
    ['tag', 'device tag'],
    ['zone-tag', 'zone tag'],
  ])('phrases %s as "%s"', (reason, phrase) => {
    expect(flavorReasonLabel(reason)).toBe(phrase);
  });

  it('falls back to the raw reason it does not know', () => {
    expect(flavorReasonLabel('sim-override')).toBe('sim-override');
  });
});

describe('decidedFinding', () => {
  it('prefers the known finding for the decided code and builds one from the registry otherwise', () => {
    expect(decidedFinding({ kind: 'succeeded', warning: { code: 'PXE-117', message: 'x' } }, [gatewayless])).toBe(
      gatewayless,
    );
    expect(decidedFinding({ kind: 'failed', code: 'PXE-110', message: 'refused' }, [gatewayless])).toEqual({
      code: 'PXE-110',
      severity: BOOT_CODES['PXE-110'].severity,
      message: 'refused',
      source: 'boot-trail',
      prefixId: null,
    });
    expect(decidedFinding({ kind: 'gaveUp', message: 'gave up' }, [])?.code).toBe('PXE-116');
    expect(decidedFinding({ kind: 'failed', code: null, message: 'x' }, [gatewayless])).toBeNull();
    expect(decidedFinding({ kind: 'starting' }, [gatewayless])).toBeNull();
  });
});

describe('OnboardingAttemptPanel', () => {
  it('focuses the running wait with its countdown and offers no action of its own', async () => {
    vi.setSystemTime(NOW_MS);
    const deadlineAtMs = NOW_MS + 150_000;
    arrange(job(), [event({ deadlineAtMs })]);
    const { container } = renderPanel({ findings: [excluded] });

    const focus = await screen.findByRole('region', { name: 'Current step' });
    expect(within(focus).getByText('Wait for a DHCP request')).toBeInTheDocument();
    expect(within(focus).getByText(/^left of /)).toBeInTheDocument();
    expect(container.querySelector(`time[datetime="${new Date(deadlineAtMs).toISOString()}"]`)).not.toBeNull();
    expect(screen.getByText(JOB.slice(0, 8))).toBeInTheDocument();
    expect(screen.getByText(/· started .+ · \d+/)).toBeInTheDocument();
    expect(screen.getByText(`${MAC} · redfish`)).toBeInTheDocument();
    expect(screen.getByText('Known before start')).toBeInTheDocument();
    expect(screen.getByText('PXE-104')).toBeInTheDocument();
    expect(screen.queryByText('Attempt steps')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(zoneBootTrail).toHaveBeenCalledWith(
        ZONE,
        expect.objectContaining({ macs: `${MAC},${OTHER_MAC}`, expectedSince: STARTED_AT }),
      ),
    );
  });

  it('polls the step rows of a running attempt faster than the zone job list', async () => {
    vi.useFakeTimers({ now: NOW_MS, shouldAdvanceTime: true });
    arrange(job(), [event({ deadlineAtMs: NOW_MS + 150_000 })]);
    renderPanel();
    await screen.findByRole('region', { name: 'Current step' });
    const listCalls = listJobs.mock.calls.length;
    const eventCalls = jobEvents.mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(STEP_EVENTS_POLL_MS * 2);
    });
    await waitFor(() => expect(jobEvents.mock.calls.length).toBeGreaterThanOrEqual(eventCalls + 2));
    expect(listJobs.mock.calls.length).toBe(listCalls);
  });

  it('keeps the running attempt when newer jobs push it off the listed page', async () => {
    vi.useFakeTimers({ now: NOW_MS, shouldAdvanceTime: true });
    arrange(job(), [event({ deadlineAtMs: NOW_MS + 150_000 })]);
    renderPanel();
    await screen.findByRole('region', { name: 'Current step' });

    listJobs.mockResolvedValue(pageOf([job({ id: NEWER_JOB, createdAt: '2026-09-22T14:03:00.000Z' })]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(OPEN_JOB_POLL_MS * 2);
    });
    await waitFor(() => expect(listJobs).toHaveBeenCalledTimes(3));

    expect(within(screen.getByRole('region', { name: 'Current step' })).getByText('Running')).toBeInTheDocument();
    expect(screen.getByText(/· started .+ · \d+/)).toBeInTheDocument();
  });

  it('states the failed step and its decided code once, with the evidence folded', async () => {
    arrange(
      job({ phase: 'FAILED', completedAt: '2026-09-22T14:02:49.000Z', error: 'PXE-110 (chain): refused' }),
      [
        event(),
        event({
          id: 'e-2',
          status: 'failed',
          eventType: 'job_failed',
          occurredAt: '2026-09-22T14:02:49.000Z',
          recordedAt: '2026-09-22T14:02:49.000Z',
          error: 'PXE-110 (chain): refused',
          result: {
            reason: { code: 'PXE-110', stage: 'chain', detail: `The zone controller heard ${MAC} and refused it.` },
          },
        }),
      ],
      trail({ pxe: { outcome: 'refused-allowlist', atMs: STARTED_MS + 37_000 } }),
    );
    renderPanel();

    const focus = await screen.findByRole('region', { name: 'Current step' });
    expect(within(focus).getByText('Failed')).toBeInTheDocument();
    expect(within(focus).getByText(/after 19\.0 s$/)).toBeInTheDocument();
    expect(screen.getAllByText('PXE-110')).toHaveLength(1);
    expect(screen.getAllByText(BOOT_CODES['PXE-110'].remedy)).toHaveLength(1);
    expect(screen.getByText('The reason is shown above.')).toBeInTheDocument();
    const evidence = screen.getByRole('button', { name: /^Boot evidence/ });
    expect(evidence).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(evidence);
    expect(
      await screen.findByText(/^marker refused-allowlist at .+ · PXE decisions are kept 7 days$/),
    ).toBeInTheDocument();
    expect(screen.getByText('The boot script was not fetched · chain hits are kept 24 hours')).toBeInTheDocument();
    expect(screen.queryByText('Known before start')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('renders a deep-linked attempt the list never carried from its own events', async () => {
    arrange(job({ id: NEWER_JOB }), [
      event(),
      event({
        id: 'e-2',
        status: 'failed',
        eventType: 'job_failed',
        occurredAt: '2026-09-22T14:02:49.000Z',
        recordedAt: '2026-09-22T14:02:49.000Z',
        error: 'PXE-110 (chain): refused',
        result: {
          reason: { code: 'PXE-110', stage: 'chain', detail: `The zone controller heard ${MAC} and refused it.` },
        },
      }),
      event({
        id: 'e-3',
        stepName: SAGA_PLAN_STEP_NAME,
        operation: null,
        status: 'failed',
        eventType: 'job_failed',
        occurredAt: '2026-09-22T14:02:49.000Z',
        recordedAt: '2026-09-22T14:02:49.000Z',
        error: 'PXE-110 (chain): refused',
      }),
    ]);
    renderPanel();

    expect(await screen.findByRole('region', { name: 'Current step' })).toHaveTextContent('Failed');
    expect(screen.getByText(/· started .+ · 19s$/)).toBeInTheDocument();
    expect(screen.getAllByText('PXE-110')).toHaveLength(1);
  });

  it('states a stopped attempt without a failure', async () => {
    arrange(job({ phase: 'ABORTED', completedAt: '2026-09-22T14:02:40.000Z', error: 'Cancelled by operator' }), [
      event({ deadlineAtMs: NOW_MS + 150_000 }),
    ]);
    renderPanel({ findings: [excluded] });

    const focus = await screen.findByRole('region', { name: 'Current step' });
    expect(within(focus).getByText('Stopped')).toBeInTheDocument();
    expect(screen.queryByText(/Enrichment failed/)).not.toBeInTheDocument();
    expect(screen.getByText('Known before start')).toBeInTheDocument();
    expect(screen.getAllByText('PXE-104')).toHaveLength(1);
  });

  it('says the attempt stopped before any step ran', async () => {
    arrange(job({ phase: 'ABORTED', completedAt: '2026-09-22T14:02:10.000Z', error: 'Cancelled by operator' }), []);
    renderPanel();

    const line = await screen.findByText('Enrichment stopped: Cancelled by operator');
    expect(line).toHaveAttribute('aria-live', 'polite');
  });

  it('states the stop reason once for an aborted attempt that finished steps', async () => {
    arrange(job({ phase: 'ABORTED', completedAt: '2026-09-22T14:02:40.000Z', error: 'Cancelled by operator' }), [
      event(),
      event({
        id: 'e-2',
        status: 'complete',
        eventType: 'step_completed',
        occurredAt: '2026-09-22T14:02:35.000Z',
        recordedAt: '2026-09-22T14:02:35.000Z',
      }),
    ]);
    renderPanel();

    const focus = await screen.findByRole('region', { name: 'Current step' });
    expect(within(focus).getByText('Stopped')).toBeInTheDocument();
    expect(within(focus).getByText('The job ended between steps')).toBeInTheDocument();
    expect(screen.getAllByText('Enrichment stopped: Cancelled by operator')).toHaveLength(1);
    expect(screen.queryByText(/Enrichment failed/)).not.toBeInTheDocument();
  });

  it('keeps the warning finding of a finished attempt with the prefix link', async () => {
    arrange(
      job({ phase: 'COMPLETED', completedAt: '2026-09-22T14:08:00.000Z' }),
      [
        event({ status: 'complete' }),
        event({
          id: 'e-2',
          stepName: 'wait_for_live_contact',
          operation: 'Wait for the live OS to reach the zone controller',
          status: 'complete',
          warning: { code: 'PXE-117', message: 'The live OS booted with a DHCP fallback.' },
        }),
      ],
      trail({
        pxe: { outcome: 'offered', atMs: STARTED_MS + 40_000 },
        chainReached: true,
        chainAtMs: STARTED_MS + 55_000,
        handoff: { ...EMPTY_BOOT_HANDOFF, flavor: 'full', flavorReason: 'default', kernelNetwork: 'dhcp-fallback' },
      }),
    );
    renderPanel({ findings: [gatewayless], enriched: true });

    expect(await screen.findByText('All steps finished')).toBeInTheDocument();
    expect(screen.getByText('PXE-117')).toBeInTheDocument();
    expect(screen.getByText(gatewayless.message)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open prefix in IPAM' })).toHaveAttribute(
      'href',
      `/prefixes/${PREFIX}/dhcp`,
    );
  });

  it('turns unknown after three failed event reads while the list stays healthy', async () => {
    listJobs.mockResolvedValue(pageOf([job()]));
    jobEvents.mockRejectedValue(new Error('boom'));
    zoneBootTrail.mockResolvedValue(trail());
    renderPanel({}, {}, new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 0 } } }));

    expect(await screen.findByText('Status unreadable for 3 polls')).toBeInTheDocument();
    expect(jobEvents).toHaveBeenCalledTimes(3);
    expect(listJobs).toHaveBeenCalledTimes(1);
  });

  it('tells a forbidden viewer so and everyone else that the trail failed', async () => {
    arrange(job(), [event()]);
    zoneBootTrail.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }));
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /^Boot evidence/ }));
    expect(await screen.findByText(TRAIL_FORBIDDEN_MESSAGE)).toBeInTheDocument();

    cleanup();
    zoneBootTrail.mockRejectedValue(new Error('boom'));
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: /^Boot evidence/ }));
    expect(await screen.findByText(TRAIL_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });

  it('drops the evidence count once a later trail read fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    arrange(job(), [event()], trail({ pxe: { outcome: 'refused-allowlist', atMs: STARTED_MS + 37_000 } }));
    renderPanel();
    expect(await screen.findByRole('button', { name: /^Boot evidence \(\d+\)$/ })).toBeInTheDocument();

    zoneBootTrail.mockRejectedValue(new Error('boom'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(BOOT_TRAIL_POLL_MS);
    });
    expect(await screen.findByRole('button', { name: 'Boot evidence' })).toBeInTheDocument();
  });

  it('shows no evidence on an adapter without a zone trail read', async () => {
    arrange(job(), [event()]);
    renderPanel({}, { zoneBootTrail: undefined });

    await screen.findByRole('region', { name: 'Current step' });
    expect(screen.queryByRole('button', { name: /^Boot evidence/ })).not.toBeInTheDocument();
    expect(zoneBootTrail).not.toHaveBeenCalled();
  });

  it('marks a machine with no candidate MAC and no BMC address as unattributed and reads no trail', async () => {
    arrange(job(), [event()]);
    renderPanel({ candidateMacs: [] });

    expect(await screen.findByText('unattributed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Boot evidence/ })).not.toBeInTheDocument();
    expect(zoneBootTrail).not.toHaveBeenCalled();
  });

  it('wraps its prose inside a nowrap table cell', async () => {
    arrange(job(), [event()]);
    renderPanel();

    expect(await screen.findByRole('region', { name: `Attempt ${JOB.slice(0, 8)}` })).toHaveClass('whitespace-normal');
  });

  it('labels a MAC the discovery-pending record named that Redfish did not', async () => {
    arrange(job(), [event()], { ...trail(), pxeMac: '52:54:00:da:00:02', pxeMacSource: 'address' });
    renderPanel({ candidateMacs: [MAC] });

    expect(await screen.findByText('52:54:00:da:00:02 · discovery-pending')).toBeInTheDocument();
    expect(screen.getByText(`${MAC} · redfish`)).toBeInTheDocument();
  });
});
