import type { BootReadinessFinding, ZoneBootReadiness, ZoneControllerDhcpHealth } from '@repo/api-client';
import { BOOT_CODES, PREFIX_FINDING_CODES } from '@repo/utils';
import { cleanup, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DiagnosticsApi } from '../../hooks/use-diagnostics-api';
import { fakeDiagnosticsApi, renderWithDiagnostics } from '../../test/diagnostics-harness';
import {
  FINDING_LINKS,
  NO_ZONE_CONTROLLER_MESSAGE,
  PREFIX_CHECKS_FORBIDDEN_MESSAGE,
  ZoneBootReadinessCard,
  zoneControllerChipLabel,
  zoneReadinessVerdict,
} from '../zone-boot-readiness-card';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

const ZONE = '44444444-4444-4444-8444-444444444444';
const PREFIX = '33333333-3333-4333-8333-333333333333';

const zctrlHealth = (over: Partial<ZoneControllerDhcpHealth> = {}): ZoneControllerDhcpHealth => ({
  instanceId: 'zctrl-a',
  online: true,
  isLeader: true,
  dhcp: { isLeader: true, hydrated: true, answering: true, pxePortBound: true },
  ...over,
});

const gatewayless: BootReadinessFinding = {
  code: 'PXE-117',
  severity: 'error',
  message: 'Prefix 192.168.200.0/24 has no gateway. Every commissioned device on it will fall back to DHCP.',
  source: 'hub-prefix',
  prefixId: PREFIX,
};

const notAnswering: BootReadinessFinding = {
  code: 'PXE-105',
  severity: 'error',
  message: 'No online zone controller answers DHCP.',
  source: 'bridge-health',
  prefixId: null,
};

const proxyPeer: BootReadinessFinding = {
  code: 'PXE-04',
  severity: 'warn',
  message: 'Prefix 10.99.1.0/24 is PROXY with no declared authoritative peer.',
  source: 'hub-prefix',
  prefixId: PREFIX,
};

const excluded: BootReadinessFinding = {
  code: 'PXE-104',
  severity: 'error',
  message: 'Prefix 10.99.1.0/24 allows 3 MACs; 3c:ec:ef:aa:bb:cc is not one of them.',
  source: 'hub-prefix',
  prefixId: PREFIX,
};

const readiness = (over: Partial<ZoneBootReadiness> = {}): ZoneBootReadiness => ({
  zoneId: ZONE,
  ready: true,
  zoneServesDhcp: true,
  bridges: [zctrlHealth(), zctrlHealth({ instanceId: 'zctrl-b', isLeader: false, dhcp: null })],
  prefixes: [
    { prefixId: PREFIX, cidr: '10.99.1.0/24', role: 'PRIMARY', dhcpMode: 'PROXY', gatewayAddress: '10.99.1.1' },
  ],
  findings: [],
  evaluated: { bridgeHealth: true, gateway: true, checkedAt: new Date().toISOString() },
  ...over,
});

const zoneReadiness = vi.fn<NonNullable<DiagnosticsApi['zoneReadiness']>>();

function renderCard(overrides: Partial<DiagnosticsApi> = {}) {
  return renderWithDiagnostics(
    <ZoneBootReadinessCard zoneId={ZONE} />,
    fakeDiagnosticsApi({
      zoneReadiness,
      hrefs: {
        ...fakeDiagnosticsApi().hrefs,
        zone: (zoneId) => `/zones/${zoneId}`,
      },
      ...overrides,
    }),
  );
}

afterEach(() => {
  cleanup();
  zoneReadiness.mockReset();
});

describe('zoneReadinessVerdict', () => {
  it('reads a check that did not run as a reason, never as no findings', () => {
    expect(
      zoneReadinessVerdict(
        readiness({ ready: false, evaluated: { bridgeHealth: true, gateway: false, checkedAt: 'x' } }),
      ),
    ).toEqual({
      kind: 'unknown',
      reason: 'the prefix checks did not run',
    });
    expect(
      zoneReadinessVerdict(
        readiness({ ready: false, bridges: [], evaluated: { bridgeHealth: false, gateway: true, checkedAt: 'x' } }),
      ),
    ).toEqual({ kind: 'unknown', reason: 'the zone controller presence hash could not be read' });
    expect(zoneReadinessVerdict(readiness({ ready: false, zoneServesDhcp: null }))).toEqual({
      kind: 'unknown',
      reason: 'no online zone controller has reported whether it answers DHCP',
    });
  });

  it('names the first blocking code ahead of any unevaluated check', () => {
    expect(
      zoneReadinessVerdict(
        readiness({
          ready: false,
          findings: [proxyPeer, gatewayless],
          evaluated: { bridgeHealth: true, gateway: false, checkedAt: 'x' },
        }),
      ),
    ).toEqual({ kind: 'blocked', first: gatewayless });
  });

  it('separates no zone controller, warnings only and ready', () => {
    expect(zoneReadinessVerdict(readiness({ ready: false, bridges: [], zoneServesDhcp: null }))).toEqual({
      kind: 'noZctrl',
    });
    expect(zoneReadinessVerdict(readiness({ findings: [proxyPeer] }))).toEqual({ kind: 'warnings' });
    expect(zoneReadinessVerdict(readiness())).toEqual({ kind: 'ready' });
  });
});

describe('zoneControllerChipLabel', () => {
  it('names the role and the dhcp health, with health unknown for a missing snapshot', () => {
    expect(zoneControllerChipLabel(zctrlHealth())).toBe('zctrl-a · leader · answering');
    expect(zoneControllerChipLabel(zctrlHealth({ isLeader: false, dhcp: null }))).toBe(
      'zctrl-a · standby · health unknown',
    );
    expect(
      zoneControllerChipLabel(
        zctrlHealth({ dhcp: { isLeader: false, hydrated: false, answering: false, pxePortBound: false } }),
      ),
    ).toBe('zctrl-a · leader · idle');
    expect(zoneControllerChipLabel(zctrlHealth({ online: false }))).toBe('zctrl-a · leader · offline');
  });
});

describe('OnboardingFindingLink', () => {
  it('links no code the prefix DHCP settings link already covers', () => {
    const prefixCodes = new Set<string>(PREFIX_FINDING_CODES);
    expect(Object.keys(FINDING_LINKS).filter((code) => prefixCodes.has(code))).toEqual([]);
  });
});

describe('ZoneBootReadinessCard', () => {
  it('renders nothing when the adapter has no zone readiness read', () => {
    const { container } = renderWithDiagnostics(<ZoneBootReadinessCard zoneId={ZONE} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names the first blocking code and links PXE-117 to the prefix in IPAM', async () => {
    zoneReadiness.mockResolvedValue(readiness({ ready: false, findings: [gatewayless] }));
    renderCard();

    expect(
      await screen.findByText(`This zone cannot network boot: PXE-117 ${BOOT_CODES['PXE-117'].title}.`),
    ).toBeInTheDocument();
    expect(screen.getByText(BOOT_CODES['PXE-117'].remedy)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open prefix in IPAM' })).toHaveAttribute(
      'href',
      `/prefixes/${PREFIX}/dhcp`,
    );
    expect(zoneReadiness).toHaveBeenCalledWith(ZONE);
  });

  it('renders exactly one link for a prefix finding', async () => {
    zoneReadiness.mockResolvedValue(readiness({ ready: false, findings: [excluded] }));
    renderCard();

    await screen.findByText(/This zone cannot network boot: PXE-104/);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Open prefix DHCP settings' })).toHaveAttribute(
      'href',
      `/prefixes/${PREFIX}/dhcp`,
    );
  });

  it("links PXE-105 to the zone's zone controllers", async () => {
    zoneReadiness.mockResolvedValue(readiness({ ready: false, zoneServesDhcp: false, findings: [notAnswering] }));
    renderCard();

    await screen.findByText(/This zone cannot network boot: PXE-105/);
    expect(screen.getByRole('link', { name: "Open the zone's zone controllers" })).toHaveAttribute(
      'href',
      `/zones/${ZONE}`,
    );
  });

  it('says the prefix checks did not run instead of showing no findings', async () => {
    zoneReadiness.mockResolvedValue(
      readiness({
        ready: false,
        evaluated: { bridgeHealth: true, gateway: false, checkedAt: new Date().toISOString() },
      }),
    );
    renderCard();

    expect(await screen.findByText('Readiness is unknown: the prefix checks did not run.')).toBeInTheDocument();
    expect(screen.queryByText(/no findings/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/No hub-side finding/)).not.toBeInTheDocument();
    expect(screen.getByText(/prefix checks 0 of 1/)).toBeInTheDocument();
  });

  it('says when the zone has no zone controller and links its card', async () => {
    zoneReadiness.mockResolvedValue(readiness({ ready: false, bridges: [], zoneServesDhcp: null }));
    renderCard();

    expect(await screen.findByText(NO_ZONE_CONTROLLER_MESSAGE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Open the zone's zone controllers" })).toHaveAttribute(
      'href',
      `/zones/${ZONE}`,
    );
  });

  it('shows the ready verdict with one chip per zone controller and the windows it evaluated', async () => {
    zoneReadiness.mockResolvedValue(readiness());
    renderCard();

    expect(await screen.findByText('This zone can network boot.')).toBeInTheDocument();
    expect(screen.getByText('zctrl-a · leader · answering')).toBeInTheDocument();
    expect(screen.getByText('zctrl-b · standby · health unknown')).toBeInTheDocument();
    expect(screen.getByText('Evaluated: zone controller presence 2 of 2 · prefix checks 1 of 1')).toBeInTheDocument();
    expect(screen.getByText(/Checked just now/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-check' })).toBeInTheDocument();
  });

  it('collapses warnings behind a count', async () => {
    zoneReadiness.mockResolvedValue(readiness({ findings: [proxyPeer] }));
    renderCard();

    expect(await screen.findByText('This zone can network boot with warnings.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show 1 finding' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives the forbidden viewer the ipam:read sentence', async () => {
    zoneReadiness.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }));
    renderCard();

    expect(await screen.findByText(PREFIX_CHECKS_FORBIDDEN_MESSAGE)).toBeInTheDocument();
  });
});
