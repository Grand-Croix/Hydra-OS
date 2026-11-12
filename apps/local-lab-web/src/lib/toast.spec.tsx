// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';

import { ToastProvider, useToast } from './toast';

function Pusher() {
  const toast = useToast();
  return (
    <>
      <button onClick={() => toast.ok('saved the stack config')}>push ok</button>
      <button onClick={() => toast.error('apply failed with 412')}>push error</button>
    </>
  );
}

function renderToasts() {
  return render(
    <ToastProvider>
      <Pusher />
    </ToastProvider>,
  );
}

function pushBoth() {
  fireEvent.click(screen.getByRole('button', { name: 'push ok' }));
  fireEvent.click(screen.getByRole('button', { name: 'push error' }));
}

afterEach(cleanup);

describe('ToastProvider', () => {
  it('renders empty polite status and alert regions before any toast', () => {
    renderToasts();

    const status = screen.getByRole('status');
    const alert = screen.getByRole('alert');

    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('');
    expect(alert.textContent).toBe('');
  });

  it('announces an ok toast in the status region and an error in the alert region', () => {
    renderToasts();
    const status = screen.getByRole('status');
    const alert = screen.getByRole('alert');

    pushBoth();

    expect(status.textContent).toContain('saved the stack config');
    expect(status.textContent).not.toContain('apply failed with 412');
    expect(alert.textContent).toContain('apply failed with 412');
    expect(alert.textContent).not.toContain('saved the stack config');
  });

  it('keeps buttons out of both live regions', () => {
    renderToasts();

    pushBoth();

    expect(within(screen.getByRole('status')).queryByRole('button')).toBeNull();
    expect(within(screen.getByRole('alert')).queryByRole('button')).toBeNull();
  });

  it('keeps the status and alert regions as siblings rather than nested', () => {
    renderToasts();
    pushBoth();

    const status = screen.getByRole('status');
    const alert = screen.getByRole('alert');

    expect(status.contains(alert)).toBe(false);
    expect(alert.contains(status)).toBe(false);
  });

  it('dismisses a clicked toast and clears its announcer text', () => {
    renderToasts();
    pushBoth();

    fireEvent.click(screen.getByRole('button', { name: /saved the stack config/ }));
    fireEvent.click(screen.getByRole('button', { name: /apply failed with 412/ }));

    expect(screen.queryByRole('button', { name: /saved the stack config/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /apply failed with 412/ })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('has no axe violations with both kinds shown', async () => {
    const view = renderToasts();
    pushBoth();

    const result = await axe.run(view.container, { rules: { 'color-contrast': { enabled: false } } });

    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});
