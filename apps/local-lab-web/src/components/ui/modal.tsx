import { Dialog, DialogContent } from '@repo/ui/components/dialog';
import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react';

const CancelRefContext = createContext<RefObject<HTMLButtonElement | null> | null>(null);

/** The shared dialog owns Escape, the focus trap and focus return. The panel sizes to its child, and
 *  focus opens on `initialFocus`, else a destructive dialog's ModalCancel, else the first tabbable. */
export function Modal({
  open,
  onClose,
  label,
  destructive = false,
  initialFocus,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  destructive?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        aria-label={label}
        hideClose
        // a destructive dialog opens on its ModalCancel so a stray Enter or Space cannot confirm data loss
        initialFocus={initialFocus ?? (destructive ? cancelRef : undefined)}
        className="border-border-dim max-h-[calc(100%-2rem)] w-max max-w-[calc(100%-2rem)] gap-0 overflow-auto rounded-lg p-0 md:w-max"
      >
        <CancelRefContext.Provider value={cancelRef}>{children}</CancelRefContext.Provider>
      </DialogContent>
    </Dialog>
  );
}

export function ModalCancel({ onClick, children = 'Cancel' }: { onClick: () => void; children?: ReactNode }) {
  const ref = useContext(CancelRefContext);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="text-text-muted hover:bg-hover-bg rounded-md px-3 py-1.5 text-sm"
    >
      {children}
    </button>
  );
}
