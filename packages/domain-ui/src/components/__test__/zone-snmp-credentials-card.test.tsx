import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toastSuccess } = vi.hoisted(() => ({ toastSuccess: vi.fn() }));

vi.mock('sonner', () => ({ toast: { success: toastSuccess } }));

import { ZoneSnmpCredentialsCard, type ZoneSnmpDefaultResult } from '../zone-snmp-credentials-card';

const onApply = vi.fn<(body: unknown) => Promise<ZoneSnmpDefaultResult>>();

async function applyV3Credentials() {
  render(<ZoneSnmpCredentialsCard onApply={onApply} />);
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'brokkr' } });
  fireEvent.change(screen.getByLabelText('Auth passphrase'), { target: { value: 'auth-pass' } });
  fireEvent.change(screen.getByLabelText('Privacy passphrase'), { target: { value: 'priv-pass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply to all PDUs' }));
  await waitFor(() => expect(onApply).toHaveBeenCalledOnce());
}

describe('ZoneSnmpCredentialsCard', () => {
  beforeEach(() => {
    onApply.mockReset();
    toastSuccess.mockReset();
  });

  it('applies the credentials as the default for the chosen roles', async () => {
    onApply.mockResolvedValue({ ok: true, usingDefault: 3, notPushed: 0 });
    await applyV3Credentials();

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ roles: ['PDU'] }));
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        'Saved the zone default; 3 devices without their own credentials use it',
      ),
    );
  });

  it('still confirms the save when no device without its own credentials matched, since the default covers later devices', async () => {
    onApply.mockResolvedValue({ ok: true, usingDefault: 0, notPushed: 0 });
    await applyV3Credentials();

    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        'Saved the zone default; every matching device has its own credentials or none exist yet',
      ),
    );
  });

  it('confirms a save whose device count the app cannot report', async () => {
    onApply.mockResolvedValue({ ok: true, usingDefault: null, notPushed: 0 });
    await applyV3Credentials();

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Saved the zone default'));
  });

  it('says why the default cannot be stored when the zone has no enrolled bridge key', async () => {
    onApply.mockResolvedValue({ ok: false, status: 409 });
    await applyV3Credentials();

    expect(
      await screen.findByText('This zone has no enrolled bridge key yet, so its SNMP default cannot be stored.'),
    ).toBeInTheDocument();
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
