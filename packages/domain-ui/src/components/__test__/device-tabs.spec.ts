import { describe, expect, it } from 'vitest';
import { deviceTabs, patchPanelSummary } from '../device-views';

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

describe('patchPanelSummary', () => {
  it.each([
    [{ panelType: 'fiber', portCount: 24 }, 'fiber · 24 ports'],
    [{ panelType: null, portCount: 48 }, '48 ports'],
    [{ panelType: null, portCount: null }, null],
  ])('%j → %j', (device, summary) => {
    expect(patchPanelSummary(device)).toBe(summary);
  });
});
