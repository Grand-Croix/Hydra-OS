import type { PduPowerUtilizationResponse } from '@repo/api-client';
import { Prisma, type PrismaClient } from '@repo/database';
import { feedSideFromText } from '@repo/utils';

export interface PduInlet {
  id: string;
  name: string;
  description: string | null;
  maximumDraw: number | null;
}

export interface PduOutletDraw {
  powerPortId: string | null;
  /** Allocated draw of the power port cabled to the outlet; null when uncabled or unset. */
  allocatedDraw: number | null;
}

export function pduPowerUtilization(inlets: PduInlet[], outlets: PduOutletDraw[]): PduPowerUtilizationResponse {
  const data = inlets.map((inlet) => {
    const fed = outlets.filter((outlet) => outlet.powerPortId === inlet.id);
    const allocatedW = fed.reduce((sum, outlet) => sum + (outlet.allocatedDraw ?? 0), 0);
    const maximumW = inlet.maximumDraw;
    return {
      powerPort: { id: inlet.id, name: inlet.name },
      feedSide: feedSideFromText(inlet.description),
      outletsFed: fed.length,
      allocatedW,
      maximumW,
      availableW: maximumW === null ? null : maximumW - allocatedW,
      utilizationPct: maximumW ? Math.round((allocatedW / maximumW) * 1000) / 10 : null,
    };
  });
  return { data, unattributedOutlets: outlets.filter((outlet) => outlet.powerPortId === null).length };
}

/** `farDeviceScope` pins the cabled power ports, e.g. to the PDU's supplier, so foreign draw stays hidden. */
export async function loadPduPowerUtilization(
  prisma: Pick<PrismaClient, 'powerPort' | '$queryRaw'>,
  deviceId: string,
  farDeviceScope: Prisma.Sql = Prisma.empty,
): Promise<PduPowerUtilizationResponse> {
  const [inlets, outlets] = await Promise.all([
    prisma.powerPort.findMany({
      where: { deviceId },
      select: { id: true, name: true, description: true, maximumDraw: true },
      orderBy: { name: 'asc' },
    }),
    prisma.$queryRaw<PduOutletDraw[]>`
      SELECT o."powerPortId" AS "powerPortId", pp."allocatedDraw" AS "allocatedDraw"
      FROM "PowerOutlet" o
      LEFT JOIN ("CableTermination" ct JOIN "Cable" cab ON cab.id = ct."cableId" AND cab."deletedAt" IS NULL)
        ON ct."terminationType" = 'POWER_OUTLET'::"CableTerminationType" AND ct."terminationId" = o.id
      LEFT JOIN "CableTermination" far
        ON far."cableId" = ct."cableId" AND far.id <> ct.id
        AND far."terminationType" = 'POWER_PORT'::"CableTerminationType"
      LEFT JOIN ("PowerPort" pp JOIN "Device" fd ON fd.id = pp."deviceId"${farDeviceScope})
        ON pp.id = far."terminationId"
      WHERE o."deviceId" = ${deviceId}`,
  ]);
  return pduPowerUtilization(inlets, outlets);
}
