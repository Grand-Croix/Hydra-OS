import { describe, expect, it } from 'vitest';
import { pduPowerUtilization } from '../pdu-power-utilization';

const inlet = { id: 'inlet-1', name: 'Inlet', description: 'Feed A', maximumDraw: 5760 };
const fedBy = (powerPortId: string | null, allocatedDraw: number | null) => ({ powerPortId, allocatedDraw });

describe('pduPowerUtilization', () => {
  it('sums the cabled draw of the outlets an inlet feeds', () => {
    const result = pduPowerUtilization([inlet], [fedBy('inlet-1', 800), fedBy('inlet-1', 640), fedBy('inlet-1', null)]);

    expect(result).toEqual({
      data: [
        {
          powerPort: { id: 'inlet-1', name: 'Inlet' },
          feedSide: 'A',
          outletsFed: 3,
          allocatedW: 1440,
          maximumW: 5760,
          availableW: 4320,
          utilizationPct: 25,
        },
      ],
      unattributedOutlets: 0,
    });
  });

  it('reports over-allocation as a negative headroom above 100%', () => {
    const [row] = pduPowerUtilization([{ ...inlet, maximumDraw: 1000 }], [fedBy('inlet-1', 1250)]).data;

    expect(row).toMatchObject({ availableW: -250, utilizationPct: 125 });
  });

  it('leaves the headroom unknown when the inlet has no maximum draw', () => {
    const [row] = pduPowerUtilization([{ ...inlet, maximumDraw: null }], [fedBy('inlet-1', 100)]).data;

    expect(row).toMatchObject({ allocatedW: 100, maximumW: null, availableW: null, utilizationPct: null });
  });

  it('splits the outlets of a dual-inlet PDU by the inlet that feeds each one', () => {
    const result = pduPowerUtilization(
      [inlet, { id: 'inlet-2', name: 'Inlet 2', description: 'Feed B', maximumDraw: 5760 }],
      [fedBy('inlet-1', 800), fedBy('inlet-2', 640), fedBy('inlet-2', 100), fedBy(null, 50)],
    );

    expect(result.data.map((row) => [row.feedSide, row.outletsFed, row.allocatedW])).toEqual([
      ['A', 1, 800],
      ['B', 2, 740],
    ]);
    expect(result.unattributedOutlets).toBe(1);
  });

  it('returns no rows for a PDU without inlets', () => {
    expect(pduPowerUtilization([], [fedBy(null, 100)])).toEqual({ data: [], unattributedOutlets: 1 });
  });
});
