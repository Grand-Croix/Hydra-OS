import type { Type } from '@nestjs/common';

import { DiscoveryDeviceRecordListener } from './discovery-device-record.listener';
import { DiscoveryQualifyListener } from './discovery-qualify.listener';

export const DISCOVERY_LISTENERS: Type<object>[] = [DiscoveryQualifyListener, DiscoveryDeviceRecordListener];

export { DiscoveryDeviceRecordListener, DiscoveryQualifyListener };
