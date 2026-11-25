import { DeviceTestStatus, DeviceTestType } from '@repo/database';
import type { AdvancedFilterFieldConfig } from '@repo/database/pagination';

export const deviceTestRunPills = {
  type: { prismaField: 'type', type: 'enum', allowedValues: Object.values(DeviceTestType) },
  status: { prismaField: 'status', type: 'enum', allowedValues: Object.values(DeviceTestStatus) },
  testPassed: { prismaField: 'testPassed', type: 'boolean' },
  startTime: { prismaField: 'startTime', type: 'date' },
} satisfies Record<string, AdvancedFilterFieldConfig>;
