import { isRecord } from '@repo/utils';
import type { ComponentType } from 'react';

type SlotComponent = ComponentType<Readonly<Record<string, unknown>>>;

// the slot id fixes the props at compile time; at run time only "is a component" can be checked
export function isSlotComponent(value: unknown): value is SlotComponent {
  return typeof value === 'function' || (isRecord(value) && '$$typeof' in value);
}
