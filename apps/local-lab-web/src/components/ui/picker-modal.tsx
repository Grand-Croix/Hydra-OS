import type { ReactNode } from 'react';

import { IconButton } from './icon-button';
import { Modal, ModalCancel } from './modal';

// shared dialog for the test-runner pickers: a titled header + ✕ close, the caller's body, and a footer
// with a note plus Cancel/confirm buttons.
export function PickerModal({
  title,
  onClose,
  width,
  footerNote,
  confirmLabel,
  onConfirm,
  confirmDisabled,
  onConfirmMouseDown,
  children,
}: {
  title: string;
  onClose: () => void;
  // full Tailwind width class (e.g. 'w-[560px]') — kept literal at the call site so the JIT emits it.
  width: string;
  footerNote?: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  onConfirmMouseDown?: () => void;
  children: ReactNode;
}) {
  return (
    <Modal open onClose={onClose} label={title}>
      <div className={`${width} max-w-full space-y-4 p-5`}>
        <div className="flex items-center justify-between">
          <div className="text-text-primary text-sm font-semibold">{title}</div>
          <IconButton label="Close" onClick={onClose} className="text-text-dim hover:text-text-primary text-sm">
            ✕
          </IconButton>
        </div>

        {children}

        <div className="flex items-center justify-between">
          {footerNote}
          <div className="flex gap-2">
            <ModalCancel onClick={onClose} />
            <button
              onClick={onConfirm}
              onMouseDown={onConfirmMouseDown}
              disabled={confirmDisabled}
              className="bg-status-offline/20 text-status-offline hover:bg-status-offline/30 rounded-md px-3 py-1.5 text-sm disabled:opacity-40"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
