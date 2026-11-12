import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { StackConfig } from '@/contract';
import { isDrafted, SLOT_PATH } from '@/features/config/draft-model';
import { tsr } from '@/lib/api';
import { useConfigDraft } from '@/lib/config-draft';
import { errorMessage, thrownBodyError } from '@/lib/errors';
import type { ConfigModel } from '@/lib/use-config-model';

export type Svc = 'hub' | 'spoke';

export const SEED_RETRY_POLL_MS = 5000;
export const SEED_BLOCKED_MESSAGE =
  'not saved — the control center could not read the live stack config, so these fields are bare defaults and saving them would erase the overlay.';

/** Mirrors StackSlotSchema's bounds (the host-collision-free slot range). */
export const MAX_SLOT = 46;

/** Every editable leaf the form shows, keyed by the path a save writes. The draft holds only what
 *  differs from this, so an untouched path stays untouched rather than being rewritten. */
export function stackConfigValues(body: StackConfig): Record<string, string> {
  const out: Record<string, string> = { [SLOT_PATH]: String(body.slot) };
  for (const svc of ['hub', 'spoke'] as const) {
    for (const [env, value] of Object.entries(body.values[svc])) out[`stackDefaults.${svc}.${env}`] = value;
  }
  for (const port of body.servicePorts) if (!port.readOnly) out[`ports.${port.key}`] = String(port.value);
  out['identity.pg.user'] = body.identity.pg.user;
  out['identity.pg.password'] = body.identity.pg.password;
  out['identity.pg.db'] = body.identity.pg.db;
  out['identity.orgId'] = body.identity.orgId;
  out['identity.redis.password'] = body.identity.redis.password;
  out['identity.mailpit.password'] = body.identity.mailpit.password;
  out['osLayerCache.originHost'] = body.osLayerCache.originHost;
  out['osLayerCache.resolvers'] = body.osLayerCache.resolvers;
  out['lan.mode'] = body.lan.mode;
  out['lan.bindAddress'] = body.lan.bindAddress;
  out['lan.publicHost'] = body.lan.publicHost;
  out['lan.datastoreAuth'] = String(body.lan.datastoreAuth);
  out['lan.expose'] = String(body.lan.expose);
  out['telemetry.enable'] = String(body.telemetry.enable);
  return out;
}

/** `model` answers what a pending revert lands on, so a reverted field shows the declared default. */
export function useStackConfigForm(model: Pick<ConfigModel, 'entry'>) {
  const store = useConfigDraft();
  const [pollSeed, setPollSeed] = useState(false);
  const cfg = tsr.getStackConfig.useQuery({
    queryKey: ['stack-config'],
    refetchInterval: pollSeed ? SEED_RETRY_POLL_MS : false,
  });
  const [loaded, setLoaded] = useState<StackConfig | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const adoptedSeededRef = useRef(false);
  const dirty = Object.keys(store.draft).length > 0;

  // layout, not passive: a save drops its draft once the refetch lands, and this must swap in the saved
  // body before that frame paints or the edited fields flash their pre-save values.
  useLayoutEffect(() => {
    if (cfg.data?.status !== 200) return;
    const body = cfg.data.body;
    setPollSeed(!body.seeded);
    // a form filled from an unseeded response holds bare defaults, so the first seeded response has to
    // overwrite it even mid-edit — saving those defaults back would erase the live overlay
    const adopt = body.seeded && !adoptedSeededRef.current;
    if (dirty && !adopt) return;
    // tracks whether what the form now shows came from a seeded body, so a later unseeded window re-arms the adopt
    adoptedSeededRef.current = body.seeded;
    setLoaded(body);
    if (adopt) {
      store.reset();
      setSaveError(null);
    }
    // dirty is a dep so the flip to clean rehydrates: by then a save's refetch has already landed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.data, dirty]);

  const values = useMemo(() => (loaded ? stackConfigValues(loaded) : {}), [loaded]);
  const catalog = cfg.data?.status === 200 ? cfg.data.body : null;
  const seedFailed = catalog !== null && !catalog.seeded;
  // the fields are bare defaults while the seed has failed; submitting edits built on them wipes the overlay
  const saveBlocked = seedFailed && dirty;

  const text = (path: string): string =>
    isDrafted(store.draft, path) ? (store.draft[path] ?? model.entry(path)?.default ?? '') : (values[path] ?? '');
  /** Writing the loaded value back drops the edit, so retyping the original leaves nothing to save. */
  const set = (path: string, value: string | null) =>
    value === values[path] ? store.clear(path) : store.set(path, value);

  return {
    catalog,
    error: errorMessage(cfg.error),
    seedFailed,
    saveBlocked,
    saveError,
    dirty,
    text,
    flag: (path: string) => text(path) === 'true',
    set,
    slot: parseInt(text(SLOT_PATH), 10) || 0,
    setSlot: (n: number) => set(SLOT_PATH, String(Math.max(0, Math.min(MAX_SLOT, n)))),
    markSaved: () => setSaveError(null),
    markSaveFailed: (err: unknown) =>
      setSaveError(thrownBodyError(err) ?? errorMessage(err) ?? 'saving the stack config failed'),
    markSaveRefused: () => setSaveError(SEED_BLOCKED_MESSAGE),
  };
}
