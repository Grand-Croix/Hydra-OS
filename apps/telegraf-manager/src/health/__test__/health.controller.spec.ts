import { describe, expect, it } from 'vitest';

import { HealthController } from '../health.controller';

describe('HealthController', () => {
  it('reports OK with the service name', () => {
    const result = new HealthController().health();
    expect(result.status).toBe('OK');
    expect(result.service).toBe('telegraf-manager');
    expect(typeof result.version).toBe('string');
  });
});
