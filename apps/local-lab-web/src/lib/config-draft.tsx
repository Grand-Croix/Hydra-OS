import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { RejectedEntry } from '@/contract';
import type { ApplyDomain } from '@/features/config/apply-model';
import { dirtyDomain, saveBody, type Draft } from '@/features/config/draft-model';
import { tsr } from '@/lib/api';
import { useToast } from '@/lib/toast';

/** One store so the gutter, the revert, the panel's "save first" and the save body read the same
 *  map. Splitting it per consumer would bring back the sources that drifted apart. */
export interface ConfigDraftStore {
  draft: Draft;
  /** The draft's own domain, else a structured form's, so the panel never offers an apply over unsaved work. */
  dirtyDomain: ApplyDomain | null;
  rejected: RejectedEntry[];
  saving: boolean;
  set: (path: string, value: string | null) => void;
  clear: (path: string) => void;
  reset: () => void;
  /** Fleet and zones edit documents, not knob paths, so they report a flag instead of drafting paths. */
  setStructuredDirty: (domain: ApplyDomain, dirty: boolean) => void;
  /** Resolves once the saved state is refetched, rejects with the refusal and keeps the draft. */
  persist: () => Promise<void>;
}

interface Scoped {
  scope: string;
  draft: Draft;
  structured: ApplyDomain | null;
  rejected: RejectedEntry[];
}

const NO_DRAFT: Draft = {};
const NO_REJECTS: RejectedEntry[] = [];
const fresh = (scope: string): Scoped => ({ scope, draft: NO_DRAFT, structured: null, rejected: NO_REJECTS });
const inScope = (s: Scoped, scope: string): Scoped => (s.scope === scope ? s : fresh(scope));

const withoutSent = (draft: Draft, sent: Draft): Draft =>
  Object.fromEntries(
    Object.entries(draft).filter(([path, value]) => !Object.hasOwn(sent, path) || sent[path] !== value),
  );

const Ctx = createContext<ConfigDraftStore | null>(null);

/** `scope` is the page's pathname. A draft belongs to the page that made it, so leaving the page (which
 *  the unsaved-nav gate asks consent for) drops it on the scope change rather than by an unmount report. */
export function ConfigDraftProvider({ scope = '', children }: { scope?: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { mutate } = tsr.putStackConfig.useMutation();
  const [state, setState] = useState<Scoped>(() => fresh(scope));
  const [saving, setSaving] = useState(false);
  const cur = inScope(state, scope);
  // deriving `cur` only hides a left page's draft until its pathname returns, so the stored state moves to
  // the new scope too; a page's mount effect runs before this one and may already have written there
  useEffect(() => setState((s) => inScope(s, scope)), [scope]);

  const edit = useCallback(
    (fn: (s: Scoped) => Partial<Scoped>) =>
      setState((s) => {
        const base = inScope(s, scope);
        return { ...base, ...fn(base) };
      }),
    [scope],
  );

  const set = useCallback(
    (path: string, value: string | null) => edit((s) => ({ draft: { ...s.draft, [path]: value } })),
    [edit],
  );
  const clear = useCallback(
    (path: string) => edit((s) => ({ draft: Object.fromEntries(Object.entries(s.draft).filter(([p]) => p !== path)) })),
    [edit],
  );
  const reset = useCallback(() => edit(() => ({ draft: NO_DRAFT })), [edit]);
  const setStructuredDirty = useCallback(
    (domain: ApplyDomain, dirty: boolean) =>
      edit((s) => ({ structured: dirty ? domain : s.structured === domain ? null : s.structured })),
    [edit],
  );

  const refresh = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['config-tree'] }),
        queryClient.invalidateQueries({ queryKey: ['stack-config'] }),
      ]),
    [queryClient],
  );

  const sent = cur.draft;
  const persist = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        // a consented leave mid-save moves the store to another page, whose state this save must not replace
        const scopeAtSave = scope;
        const editIfStill = (fn: (s: Scoped) => Partial<Scoped>) =>
          setState((s) => (s.scope === scopeAtSave ? { ...s, ...fn(s) } : s));
        setSaving(true);
        mutate(
          { body: saveBody(sent) },
          {
            onSuccess: (res) => {
              const { rejected } = res.body;
              editIfStill(() => ({ rejected }));
              // the draft is dropped only after the refetch lands, so the fields never flash the pre-save body
              void refresh().then(() => {
                editIfStill((s) => ({ draft: withoutSent(s.draft, sent) }));
                setSaving(false);
                toast.ok(
                  rejected.length === 0
                    ? 'Config saved'
                    : `Config saved — ${rejected.length} not written, listed below`,
                );
                resolve();
              });
            },
            onError: (err: unknown) => {
              setSaving(false);
              void refresh();
              reject(err);
            },
          },
        );
      }),
    [mutate, sent, scope, refresh, toast],
  );

  const value = useMemo<ConfigDraftStore>(
    () => ({
      draft: cur.draft,
      dirtyDomain: dirtyDomain(cur.draft) ?? cur.structured,
      rejected: cur.rejected,
      saving,
      set,
      clear,
      reset,
      setStructuredDirty,
      persist,
    }),
    [cur.draft, cur.structured, cur.rejected, saving, set, clear, reset, setStructuredDirty, persist],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useConfigDraft(): ConfigDraftStore {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useConfigDraft must be used within a ConfigDraftProvider');
  return ctx;
}
