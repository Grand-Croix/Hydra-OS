import { ServerLifecycleStatus } from '@repo/database';
import { describe, expect, it } from 'vitest';

import { latestWipeReport, scratchAllowlist, type ScratchWipeEvidence } from '../scratch-allowlist';

const WIPED = { serial: 'S1', wwn: 'eui.0001', result: 'pass' };

const BASE_REPORT = {
  actionType: 'deprovision',
  result: 'pass',
  recordedAt: new Date('2026-10-01T00:00:00Z'),
  report: {
    disks: [WIPED],
    preserved_disks: [{ serial: 'KEEP', wwn: 'eui.keep' }],
    skipped_disks: [{ name: 'sdz', reason: 'usb' }],
  },
};

function evidence(overrides: Partial<ScratchWipeEvidence> = {}): ScratchWipeEvidence {
  return {
    lifecycleStatus: ServerLifecycleStatus.INVENTORY,
    latestReport: BASE_REPORT,
    latestDeploymentStart: new Date('2026-09-01T00:00:00Z'),
    ...overrides,
  };
}

describe('scratchAllowlist', () => {
  it('allowlists the disks the latest passing wipe sanitized', () => {
    expect(scratchAllowlist(evidence())).toEqual({ ok: true, allowlist: [{ serial: 'S1', wwn: 'eui.0001' }] });
  });

  it('allowlists disks that were crypto-erased', () => {
    const report = { disks: [{ serial: 'S3', wwn: 'eui.3', result: 'pass_crypto_erase' }] };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S3', wwn: 'eui.3' }],
    });
  });

  it('never allowlists preserved or skipped disks', () => {
    const serialized = JSON.stringify(scratchAllowlist(evidence()));
    expect(serialized).not.toContain('KEEP');
    expect(serialized).not.toContain('eui.keep');
  });

  it('drops a serial shared with a preserved namespace so only the WWN identifies the disk', () => {
    const report = {
      disks: [{ serial: 'CTRL0', wwn: 'eui.ns1', result: 'pass' }],
      preserved_disks: [{ serial: 'CTRL0', wwn: 'eui.ns2' }],
    };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: null, wwn: 'eui.ns1' }],
    });
  });

  it('drops identifiers shared by two wiped namespaces', () => {
    const report = {
      disks: [
        { serial: 'CTRL0', wwn: 'eui.ns1', result: 'pass' },
        { serial: 'CTRL0', wwn: 'eui.ns2', result: 'pass' },
      ],
    };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [
        { serial: null, wwn: 'eui.ns1' },
        { serial: null, wwn: 'eui.ns2' },
      ],
    });
  });

  it('rejects a wiped disk whose only identifier is shared with a preserved disk', () => {
    const report = {
      disks: [{ serial: 'X', wwn: null, result: 'pass' }],
      preserved_disks: [{ serial: 'X', wwn: null }],
    };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report lists no wiped disk with a unique serial or WWN',
    });
  });

  it('drops a serial that a disk with a failed wipe also reports', () => {
    const report = {
      disks: [
        { serial: 'S1', wwn: 'eui.0001', result: 'pass' },
        { serial: 'S1', wwn: 'eui.0002', result: 'fail' },
      ],
    };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: null, wwn: 'eui.0001' }],
    });
  });

  it('trims whitespace around a serial', () => {
    const report = { disks: [{ serial: ' S1 ', wwn: 'eui.0001', result: 'pass' }] };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
    });
  });

  it('treats a blank serial as missing', () => {
    const report = { disks: [{ serial: '  ', wwn: 'eui.9', result: 'pass' }] };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: null, wwn: 'eui.9' }],
    });
  });

  it('accepts a device that was never deployed', () => {
    expect(scratchAllowlist(evidence({ latestDeploymentStart: null }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
    });
  });

  it('accepts a commission wipe', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, actionType: 'commission' } }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
    });
  });

  it('rejects a device that is not in inventory', () => {
    expect(scratchAllowlist(evidence({ lifecycleStatus: ServerLifecycleStatus.PROVISIONED }))).toEqual({
      ok: false,
      reason: 'the device is not in inventory',
    });
  });

  it('rejects a device with no wipe report', () => {
    expect(scratchAllowlist(evidence({ latestReport: null }))).toEqual({
      ok: false,
      reason: 'the device has no disk wipe report',
    });
  });

  it('rejects a failed wipe', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, result: 'fail' } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe did not pass',
    });
  });

  it('rejects a wipe that came from provisioning', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, actionType: 'provision' } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe came from provision, not commission or deprovision',
    });
  });

  it('rejects a device deployed after its latest wipe', () => {
    expect(scratchAllowlist(evidence({ latestDeploymentStart: new Date('2026-10-02T00:00:00Z') }))).toEqual({
      ok: false,
      reason: 'the device was deployed after its latest disk wipe',
    });
  });

  it('rejects a wipe recorded when the latest deployment started', () => {
    expect(scratchAllowlist(evidence({ latestDeploymentStart: new Date(BASE_REPORT.recordedAt) }))).toEqual({
      ok: false,
      reason: 'the device was deployed after its latest disk wipe',
    });
  });

  it('rejects a wipe report with no job time', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, recordedAt: new Date('invalid') } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report has no matching job on the hub; deprovision the device to wipe it again',
    });
  });

  it('leaves out disks whose wipe failed or that have no serial and no WWN', () => {
    const report = {
      disks: [WIPED, { serial: 'S2', wwn: null, result: 'fail' }, { serial: '', wwn: null, result: 'pass' }],
    };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
    });
  });

  it('leaves out a disk with no result', () => {
    const report = { disks: [WIPED, { serial: 'S4', wwn: 'eui.4' }] };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: true,
      allowlist: [{ serial: 'S1', wwn: 'eui.0001' }],
    });
  });

  it('rejects a report that lists no wiped disks', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report: { disks: [] } } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report lists no wiped disk with a unique serial or WWN',
    });
  });

  it('rejects a report without a disks list', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report: {} } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report lists no wiped disk with a unique serial or WWN',
    });
  });

  it('rejects a malformed report', () => {
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report: { disks: 'nope' } } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report is malformed',
    });
  });

  it('rejects a report whose preserved disks are malformed', () => {
    const report = { disks: [WIPED], preserved_disks: 'nope' };
    expect(scratchAllowlist(evidence({ latestReport: { ...BASE_REPORT, report } }))).toEqual({
      ok: false,
      reason: 'the latest disk wipe report is malformed',
    });
  });
});

describe('latestWipeReport', () => {
  function wipe(jobId: string, receivedAt: string) {
    return {
      jobId,
      actionType: 'deprovision',
      result: 'pass',
      report: { disks: [WIPED] },
      receivedAt: new Date(receivedAt),
    };
  }

  function orphan(receivedAt: string) {
    return {
      jobId: 'jX',
      actionType: 'commission',
      result: 'fail',
      report: { disks: [] },
      receivedAt: new Date(receivedAt),
    };
  }

  const j2Times = [{ id: 'j2', createdAt: new Date('2026-10-01T00:00:00Z') }];
  const j2Latest = {
    actionType: 'deprovision',
    result: 'pass',
    recordedAt: new Date('2026-10-01T00:00:00Z'),
    report: { disks: [WIPED] },
  };

  it('picks the report whose wipe job the hub created last, whatever its receipt time or input position', () => {
    const newerFailing = { ...wipe('j2', '2026-10-01T01:00:00Z'), result: 'fail', report: { disks: [] } };
    const olderPassing = wipe('j1', '2026-10-05T00:00:00Z');
    const jobTimes = [
      { id: 'j1', createdAt: new Date('2026-09-01T00:00:00Z') },
      { id: 'j2', createdAt: new Date('2026-10-01T00:00:00Z') },
    ];
    const newerFailingLatest = {
      actionType: 'deprovision',
      result: 'fail',
      recordedAt: new Date('2026-10-01T00:00:00Z'),
      report: { disks: [] },
    };

    expect(latestWipeReport([newerFailing, olderPassing], jobTimes)).toEqual(newerFailingLatest);
    expect(latestWipeReport([olderPassing, newerFailing], jobTimes)).toEqual(newerFailingLatest);
  });

  it('ignores an orphan report received before the latest wipe job was created', () => {
    const reports = [orphan('2026-09-15T00:00:00Z'), wipe('j2', '2026-10-01T01:00:00Z')];
    expect(latestWipeReport(reports, j2Times)).toEqual(j2Latest);
    expect(latestWipeReport([...reports].reverse(), j2Times)).toEqual(j2Latest);
  });

  it('fails closed on an orphan report received after the latest wipe job was created', () => {
    const reports = [orphan('2026-10-02T00:00:00Z'), wipe('j2', '2026-10-01T01:00:00Z')];
    const result = latestWipeReport(reports, j2Times);
    expect(Number.isNaN(result?.recordedAt.getTime())).toBe(true);
    const reversed = latestWipeReport([...reports].reverse(), j2Times);
    expect(Number.isNaN(reversed?.recordedAt.getTime())).toBe(true);
  });

  it('fails closed on an orphan report received when the latest wipe job was created', () => {
    const result = latestWipeReport([orphan('2026-10-01T00:00:00Z'), wipe('j2', '2026-10-01T01:00:00Z')], j2Times);
    expect(Number.isNaN(result?.recordedAt.getTime())).toBe(true);
  });

  it('fails closed on an orphan report with an unreadable receipt time', () => {
    const result = latestWipeReport([orphan('invalid'), wipe('j2', '2026-10-01T01:00:00Z')], j2Times);
    expect(Number.isNaN(result?.recordedAt.getTime())).toBe(true);
  });

  it('fails closed when every report is an orphan', () => {
    const result = latestWipeReport([orphan('2026-01-01T00:00:00Z')], []);
    expect(Number.isNaN(result?.recordedAt.getTime())).toBe(true);
  });

  it('returns null when the device has no reports', () => {
    expect(latestWipeReport([], [])).toBeNull();
  });
});
