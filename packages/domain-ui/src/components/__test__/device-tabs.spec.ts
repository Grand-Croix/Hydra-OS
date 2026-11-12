import { describe, expect, it } from 'vitest';
import { deviceTabs, patchPanelSummary, sharedDeviceTabs, withSharedDeviceTabs } from '../device-views';

const counts = {
  interfaces: 0,
  consolePorts: 0,
  consoleServerPorts: 0,
  powerPorts: 0,
  powerOutlets: 0,
  frontPorts: 0,
  rearPorts: 0,
  cables: 0,
};
const names = (...args: Parameters<typeof deviceTabs>) => deviceTabs(...args).map((tab) => tab.name);

describe('deviceTabs', () => {
  it('keeps Interfaces on an empty active device', () => {
    expect(names({ counts, rackAssignment: null })).toEqual(['Overview', 'Interfaces', 'Changelog', 'Metadata']);
  });

  it('drops Interfaces on passive hardware that has none', () => {
    expect(names({ counts, rackAssignment: null }, { passive: true })).toEqual(['Overview', 'Changelog', 'Metadata']);
  });

  it('shows a patch panel its ports, cables and rack', () => {
    const rackAssignment = { rack: { id: 'r', name: 'R1' }, position: 38, face: 'REAR' as const, heightU: 1 };
    expect(
      names({ counts: { ...counts, frontPorts: 24, rearPorts: 24, cables: 2 }, rackAssignment }, { passive: true }),
    ).toEqual(['Overview', 'Front/Rear', 'Cables', 'Rack', 'Changelog', 'Metadata']);
  });
});

describe('sharedDeviceTabs', () => {
  it('leaves out the Overview, Interfaces and Metadata tabs a server or bridge page owns', () => {
    const rackAssignment = { rack: { id: 'r', name: 'R1' }, position: 1, face: 'FRONT' as const, heightU: 8 };
    const tabs = sharedDeviceTabs({
      counts: { ...counts, interfaces: 12, consolePorts: 1, powerPorts: 2, cables: 14 },
      rackAssignment,
    });
    expect(tabs.map((tab) => tab.name)).toEqual(['Console', 'Power', 'Cables', 'Rack', 'Changelog']);
  });

  it('keeps only Changelog for a device with nothing physical recorded', () => {
    expect(sharedDeviceTabs({ counts, rackAssignment: null }).map((tab) => tab.name)).toEqual(['Changelog']);
  });
});

describe('withSharedDeviceTabs', () => {
  const own = [
    { name: 'Overview', segment: '' },
    { name: 'Netplan', segment: 'netplan' },
    { name: 'Metadata', segment: 'metadata' },
  ];

  it('places the shared tabs after the anchor tab', () => {
    expect(withSharedDeviceTabs(own, { counts, rackAssignment: null }, 'netplan').map((tab) => tab.name)).toEqual([
      'Overview',
      'Netplan',
      'Changelog',
      'Metadata',
    ]);
  });

  it('appends them when the anchor is missing', () => {
    expect(withSharedDeviceTabs(own, { counts, rackAssignment: null }, 'networking').at(-1)?.name).toBe('Changelog');
  });
});

describe('patchPanelSummary', () => {
  it.each([
    [{ panelType: 'fiber', portCount: 24 }, 'fiber · 24 ports'],
    [{ panelType: null, portCount: 48 }, '48 ports'],
    [{ panelType: null, portCount: null }, null],
  ])('%j → %j', (device, summary) => {
    expect(patchPanelSummary(device)).toBe(summary);
  });
});
