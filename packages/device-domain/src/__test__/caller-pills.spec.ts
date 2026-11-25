import { Prisma } from '@repo/database';
import {
  type ListFilterFieldSpec,
  parseFiltersString,
  resolveQueryFilters,
  withListFilterRejection,
} from '@repo/database/pagination';
import { describe, expect, it } from 'vitest';
import { cableListConditions, cablePaginationConfig } from '../cable-ends.query';
import {
  FEED_SIDE_CALLER_PILLS,
  feedSidePillConditions,
  INTERFACE_CALLER_PILLS,
  INTERFACE_TABLE,
  interfacePillConditions,
  PORT_CALLER_PILLS,
  portPillConditions,
  POWER_PORT_TABLE,
} from '../port-page.query';

const strictly = <T>(run: () => T): T =>
  withListFilterRejection((issues) => {
    throw new Error(issues.join('; '));
  }, run);

const valuesOf = (spec: ListFilterFieldSpec) =>
  spec.allowedValues ?? (spec.type === 'boolean' || spec.type === 'absent' ? ['Yes', 'No'] : ['qa71']);

/** Every `field:op:value` a client may send for `pills`: each value of each field, with eq and neq. */
function vocabulary(pills: Readonly<Record<string, ListFilterFieldSpec>>): string[] {
  return Object.entries(pills).flatMap(([field, spec]) =>
    valuesOf(spec).flatMap((value) => [`${field}:eq:${value}`, `${field}:neq:${value}`]),
  );
}

const sideIs = (side: string) => Prisma.sql`side = ${side}`;

const LISTS: Array<{
  name: string;
  pills: Readonly<Record<string, ListFilterFieldSpec>>;
  apply: (f: string) => unknown[];
}> = [
  {
    name: 'ports',
    pills: PORT_CALLER_PILLS,
    apply: (f) => portPillConditions(POWER_PORT_TABLE, parseFiltersString(f)),
  },
  {
    name: 'interfaces',
    pills: INTERFACE_CALLER_PILLS,
    apply: (f) => [
      ...portPillConditions(INTERFACE_TABLE, parseFiltersString(f)),
      ...interfacePillConditions(parseFiltersString(f)),
    ],
  },
  {
    name: 'power ports and outlets',
    pills: FEED_SIDE_CALLER_PILLS,
    apply: (f) => [
      ...portPillConditions(POWER_PORT_TABLE, parseFiltersString(f)),
      ...feedSidePillConditions(parseFiltersString(f), sideIs),
    ],
  },
  {
    name: 'cables',
    pills: cablePaginationConfig.callerFilterFields ?? {},
    apply: (f) => cableListConditions('c', { filters: f }),
  },
];

describe.each(LISTS)('$name caller pills', ({ pills, apply }) => {
  it.each(vocabulary(pills))('accepts %s under strict filters and applies it', (tuple) => {
    expect(() => strictly(() => resolveQueryFilters(tuple, { callerFilterFields: pills }))).not.toThrow();
    expect(apply(tuple)).toHaveLength(1);
  });

  it('refuses a value outside each bounded pill', () => {
    const bounded = Object.entries(pills).filter(([, spec]) => spec.allowedValues || spec.type === 'boolean');
    expect(bounded.length).toBeGreaterThan(0);
    for (const [field] of bounded) {
      expect(() => strictly(() => resolveQueryFilters(`${field}:eq:qa-bogus`, { callerFilterFields: pills }))).toThrow(
        `Invalid value "qa-bogus" for "${field}"`,
      );
    }
  });
});

it('accepts the cable device pill with contains, which it applies as a substring match', () => {
  expect(() => strictly(() => resolveQueryFilters('device:contains:gpu', cablePaginationConfig))).not.toThrow();
  expect(cableListConditions('c', { filters: 'device:contains:gpu' })).toHaveLength(1);
});
