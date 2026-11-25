// The one-line connection summary at the top of the plugin page.
import { describe, expect, it } from 'vitest';

import type { HydraConnectStatus } from '../../api-schemas';
import { connectionSummary } from '../connection-line';

const NOW = new Date('2026-11-16T12:02:00Z').getTime();

const status = (overrides: Partial<HydraConnectStatus> = {}): HydraConnectStatus => ({
  enabled: true,
  url: 'https://connect.hydrahost.com',
  registered: true,
  instanceId: 'bi_01h455vb4pex5vsknk084sn02q',
  registeredAt: new Date('2026-11-01T00:00:00Z'),
  lastHeartbeatAt: new Date('2026-11-16T12:00:00Z'),
  lastEventSentAt: null,
  updateNotice: null,
  usageNoticeDismissedAt: null,
  ...overrides,
});

describe('connectionSummary', () => {
  it.each([
    ['off', status({ enabled: false }), 'off', 'Off on this hub'],
    ['unregistered', status({ registered: false, instanceId: null }), 'pending', 'Not connected yet'],
    ['no event yet', status(), 'on', 'Connected · last seen 2 minutes ago'],
    [
      'event sent',
      status({ lastEventSentAt: new Date('2026-11-16T11:02:00Z') }),
      'on',
      'Connected · last seen 2 minutes ago · last event sent 1 hour ago',
    ],
    ['no heartbeat yet', status({ lastHeartbeatAt: null }), 'on', 'Connected'],
  ] as const)('%s', (_name, input, tone, text) => {
    const summary = connectionSummary(input, NOW);
    expect(summary.tone).toBe(tone);
    expect(summary.parts.join(' · ')).toBe(text);
  });
});
