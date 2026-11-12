import { useBlocker } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

const LEAVE_PROMPT = 'This secret will not be shown again. Leave anyway?';

/** The secret is unrecoverable once it leaves the screen, so an accidental Esc, outside press or
 *  navigation must not take it: only `dismiss` closes, and leaving the route asks first.
 *  A caller that dismisses and navigates in one handler still holds the armed blocker options of
 *  the last render, so the acknowledgement is kept in a ref the blocker reads live.
 *  `details` is typed structurally to keep the Base UI dialog contract out of this package's deps. */
export function useGuardOneTimeSecret(active: boolean, onDismiss: () => void) {
  const acknowledged = useRef(false);

  useEffect(() => {
    if (active) acknowledged.current = false;
  }, [active]);

  useBlocker({
    shouldBlockFn: () => !acknowledged.current && !window.confirm(LEAVE_PROMPT),
    enableBeforeUnload: true,
    disabled: !active,
  });

  const dismiss = () => {
    acknowledged.current = true;
    onDismiss();
  };

  return {
    dismiss,
    onOpenChange: (open: boolean, details: { reason: string }) => {
      if (!open && details.reason === 'close-press') dismiss();
    },
  };
}
