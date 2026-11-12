import { type CableTerminationType, Prisma } from '@repo/database';

export type DevicePortType = Exclude<CableTerminationType, 'CIRCUIT_TERMINATION'>;

// A closed set of table names keeps `Prisma.raw` away from caller input. Each table has `id`, `name` and a
// `deviceId` that joins `Device`; CIRCUIT_TERMINATION is the one end kind without a device.
export const DEVICE_PORT_TABLES: Readonly<Record<DevicePortType, Prisma.Sql>> = {
  INTERFACE: Prisma.raw('"Interface"'),
  CONSOLE_PORT: Prisma.raw('"ConsolePort"'),
  CONSOLE_SERVER_PORT: Prisma.raw('"ConsoleServerPort"'),
  POWER_PORT: Prisma.raw('"PowerPort"'),
  POWER_OUTLET: Prisma.raw('"PowerOutlet"'),
  FRONT_PORT: Prisma.raw('"FrontPort"'),
  REAR_PORT: Prisma.raw('"RearPort"'),
};
