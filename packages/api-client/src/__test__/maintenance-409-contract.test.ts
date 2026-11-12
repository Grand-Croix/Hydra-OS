import { isAppRoute, type AppRoute } from '@ts-rest/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contract, MAINTENANCE_GATED_ROUTES } from '../contract/index';
import { MAINTENANCE_GATED_JOB_TYPES, maintenanceGatedActions } from '../contract/maintenance-gate';
import { MAINTENANCE_WINDOW_409_DESCRIPTION } from '../contract/responses';

function maintenance409(route: AppRoute): z.ZodTypeAny | null {
  const responses: Record<number, unknown> = route.responses;
  const schema = responses[409];
  return schema instanceof z.ZodType && schema.description === MAINTENANCE_WINDOW_409_DESCRIPTION ? schema : null;
}

describe('maintenance-gated customer routes declare 409', () => {
  const gated = new Set(Object.keys(MAINTENANCE_GATED_ROUTES));
  const routes = Object.entries(contract).flatMap(
    ([key, route]): Array<[string, AppRoute]> => (isAppRoute(route) ? [[key, route]] : []),
  );

  it.each(routes)('%s declares the maintenance 409 only when it is listed as gated', (key, route) => {
    const schema = maintenance409(route);
    expect(schema !== null).toBe(gated.has(key));
    if (!schema) return;
    expect(schema.safeParse({ statusCode: 409, message: 'This data center is under maintenance' }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
    expect(route.responses).not.toHaveProperty('503');
  });

  it('annotates every gated job type and no operator deprovision', () => {
    expect(maintenanceGatedActions(MAINTENANCE_GATED_ROUTES)).toEqual(MAINTENANCE_GATED_JOB_TYPES);
  });

  it('leaves customer deprovision ungated so end-rental stays open inside a maintenance window: its 409 is the in-flight refusal', () => {
    expect(maintenance409(contract.deprovisionDeployment)).toBeNull();
  });
});
