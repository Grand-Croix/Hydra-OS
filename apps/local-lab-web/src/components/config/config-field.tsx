import { Field, FieldDescription, FieldLabel } from '@repo/ui/components/field';
import type { ReactNode } from 'react';
import { createContext, useContext } from 'react';

import { ProvenanceChips } from '@/components/config/provenance-chips';
import { IconButton } from '@/components/ui/icon-button';
import { fieldState } from '@/features/config/draft-model';
import { knobAnchor } from '@/features/config/knob-location';
import { useConfigDraft } from '@/lib/config-draft';
import { fieldProvenance } from '@/lib/config-tree';
import { useConfigModel } from '@/lib/use-config-model';
import { useScrollIntoViewOnMount } from '@/lib/use-scroll-into-view';

/** The sidebar's active-leaf bar, turned vertical. Outside the control, so it competes with neither
 *  the focus border nor the danger tint. */
function ChangedGutter({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`w-0.5 shrink-0 self-stretch ${on ? 'bg-accent shadow-[0_0_4px_var(--color-accent-glow)]' : 'bg-transparent'}`}
    />
  );
}

export interface ConfigFieldProps {
  /** The canonical path. Provenance, the draft state and the anchor are all read by it. */
  path: string;
  label: string;
  /** The short machine name an operator greps for, shown beside the label. */
  tag?: string;
  description?: string;
  danger?: boolean;
  children: (control: { disabled: boolean; id: string }) => ReactNode;
}

/** In context, not a prop: a field group added later cannot silently opt out, which is how ports and
 *  identity kept showing while the toggle claimed otherwise. Default off for every other consumer. */
export const ChangedOnlyContext = createContext(false);

/** The `@repo/ui` field primitives every `@repo/ui/form/*` input renders, without its react-hook-form
 *  Controller: the draft map is this form's state, and a second store would drift from it. */
export function ConfigField({ path, label, tag, description, danger, children }: ConfigFieldProps) {
  const changedOnly = useContext(ChangedOnlyContext);
  const store = useConfigDraft();
  const entry = useConfigModel().entry(path);
  const anchor = knobAnchor(path);
  useScrollIntoViewOnMount(anchor);
  const prov = fieldProvenance(entry);
  const state = fieldState(path, store.draft, entry);
  if (changedOnly && !state.changed) return null;

  // The label wraps only its own text: a control nested inside a <label> inherits the whole row as its
  // accessible name, which made the revert button announce the entire field.
  const controlId = `${anchor}-input`;
  const revert = () => (state.dirty ? store.clear(path) : store.set(path, null));

  return (
    <div id={anchor} className="flex scroll-mt-4 gap-2">
      <ChangedGutter on={state.changed} />
      <Field className="min-w-0 flex-1 gap-0.5 [&>*]:w-auto">
        <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <FieldLabel
            htmlFor={controlId}
            className={`font-sans text-[11px] font-normal tracking-normal normal-case ${danger ? 'text-status-offline' : 'text-text-muted'}`}
          >
            {label}
          </FieldLabel>
          {tag && <span className="text-text-label font-mono">{tag}</span>}
          {danger && (
            <span className="text-status-offline" title="changing this weakens a production-path check">
              ⚠
            </span>
          )}
          {state.canRevert && (
            <IconButton
              label={`Revert ${label}`}
              onClick={revert}
              className="text-accent/80 hover:text-accent text-[11px]"
              title={state.revertTo === null ? 'revert' : `revert to ${state.revertTo}`}
            >
              revert
            </IconButton>
          )}
          {prov ? (
            <ProvenanceChips prov={prov} />
          ) : (
            <span
              className="text-text-dim ml-auto shrink-0 font-mono text-[10px]"
              title={`${path} is not in the config model — the devenv eval seed failed, or Nix does not declare this knob`}
            >
              ?
            </span>
          )}
        </span>
        {children({ disabled: prov?.locked === true, id: controlId })}
        {description && (
          <FieldDescription className="text-text-dim text-[10px] leading-snug">{description}</FieldDescription>
        )}
        {state.changed && state.revertTo !== null && (
          <span className="text-text-dim font-mono text-[10px]">was {state.revertTo}</span>
        )}
        {prov?.locked && <span className="text-status-warning/70 text-[10px]">{prov.lockReason}</span>}
      </Field>
    </div>
  );
}
