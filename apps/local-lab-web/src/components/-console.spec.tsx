// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GateModal, type GateView } from './console';

function Harness({
  destructive = false,
  needsPassword = false,
  onCancel = () => {},
  onConfirm = () => {},
}: {
  destructive?: boolean;
  needsPassword?: boolean;
  onCancel?: () => void;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const gate: GateView = {
    label: 'Wipe the fleet',
    destructive,
    needsPassword,
    password: '',
    setPassword: () => {},
    error: '',
    busy: false,
    confirm: () => {
      onConfirm();
      setOpen(false);
    },
    cancel: () => {
      onCancel();
      setOpen(false);
    },
  };
  return (
    <>
      <button onClick={() => setOpen(true)}>open gate</button>
      {open && <GateModal gate={gate} />}
    </>
  );
}

function openGate(props: Parameters<typeof Harness>[0] = {}): HTMLElement {
  render(<Harness {...props} />);
  const trigger = screen.getByRole('button', { name: 'open gate' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

function pressBackdrop(): void {
  const backdrop = document.querySelector<HTMLElement>('[role="presentation"]');
  if (!backdrop) throw new Error('the modal rendered no backdrop');
  fireEvent.pointerDown(backdrop, { button: 0, pointerType: 'mouse' });
  fireEvent.mouseDown(backdrop, { button: 0 });
  fireEvent.pointerUp(backdrop, { button: 0, pointerType: 'mouse' });
  fireEvent.mouseUp(backdrop, { button: 0 });
  fireEvent.click(backdrop, { button: 0 });
}

afterEach(cleanup);

describe('GateModal', () => {
  it('renders as a dialog named by its gate', () => {
    openGate({ destructive: true });

    expect(screen.getByRole('dialog', { name: 'Confirm: Wipe the fleet' })).toBeTruthy();
  });

  it('cancels on Escape', async () => {
    const onCancel = vi.fn();
    openGate({ onCancel });

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open when the backdrop is pressed', async () => {
    const onCancel = vi.fn();
    openGate({ onCancel });
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    pressBackdrop();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBe(dialog);
  });

  it('returns focus to the trigger once it closes', async () => {
    const trigger = openGate();

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('hides the page behind it from assistive tech and keeps Tab inside', async () => {
    const trigger = openGate({ destructive: true });
    const dialog = screen.getByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    expect(trigger.closest('[aria-hidden="true"]')).toBeTruthy();
    const guards = [...document.querySelectorAll<HTMLElement>('[data-base-ui-focus-guard]')];
    expect(guards.length).toBeGreaterThan(0);
    guards.at(-1)?.focus();
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });

  it('opens a destructive gate on Cancel so a stray Enter cannot confirm', async () => {
    openGate({ destructive: true });

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' })));
  });

  it('opens a passwordless gate on its submit button, so Enter confirms', async () => {
    const onConfirm = vi.fn();
    openGate({ onConfirm });
    const run = screen.getByRole('button', { name: 'Run' });

    await waitFor(() => expect(document.activeElement).toBe(run));
    expect(run.getAttribute('type')).toBe('submit');
    fireEvent.submit(run);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('opens a password gate on the password field, which submits on Enter', async () => {
    const onConfirm = vi.fn();
    openGate({ destructive: true, needsPassword: true, onConfirm });
    const field = screen.getByLabelText(/sudo password/);

    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.submit(field);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
