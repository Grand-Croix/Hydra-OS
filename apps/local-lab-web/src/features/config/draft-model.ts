import { applyClassFor, strongestApplyClass, type ApplyClass, type ConfigTreeEntry } from '@/contract';
import { APPLY_DOMAIN, type ApplyDomain } from '@/features/config/apply-model';

/** Unsaved edits by canonical path. Null is the contract's revert channel: it drops the overlay key. */
export type Draft = Readonly<Record<string, string | null>>;

/** The slot rides in its own body field, because a move is checked against sibling claims. */
export const SLOT_PATH = 'stack.slot';

export interface FieldState {
  dirty: boolean;
  overridden: boolean;
  /** One answer for the gutter and the "changed only" filter, so the two cannot disagree. */
  changed: boolean;
  /** The saved value for an unsaved edit, the declared default for a saved override. */
  revertTo: string | null;
  canRevert: boolean;
}

export const isDrafted = (draft: Draft, path: string): boolean => Object.hasOwn(draft, path);

/** Undoing an edit needs only the draft; undoing a saved override needs a declared value to land on. */
export function fieldState(path: string, draft: Draft, entry?: ConfigTreeEntry): FieldState {
  const dirty = isDrafted(draft, path);
  const overridden = entry?.overridden === true;
  const declared = entry?.default ? entry.default : null;
  const locked = Boolean(entry?.pinnedBy);
  return {
    dirty,
    overridden,
    changed: dirty || overridden,
    revertTo: dirty ? (entry?.value ?? null) : overridden ? declared : null,
    canRevert: !locked && (dirty || (overridden && declared !== null)),
  };
}

/** A path no rule classifies is held back as stack work, the same domain its unclassified row has. */
export function dirtyDomain(draft: Draft): ApplyDomain | null {
  const paths = Object.keys(draft);
  if (paths.length === 0) return null;
  const strongest = strongestApplyClass(paths.map(applyClassFor).filter((c): c is ApplyClass => c !== null));
  return strongest === null ? 'stack' : APPLY_DOMAIN[strongest];
}

export function saveBody(draft: Draft): { entries: Record<string, string | null>; slot?: number } {
  const { [SLOT_PATH]: slot, ...entries } = draft;
  return slot == null ? { entries } : { entries, slot: parseInt(slot, 10) };
}
