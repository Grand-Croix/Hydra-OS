import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GrantResponse, NetbirdZoneSummary } from '../../schemas';
import { client } from '../api';
import { RequestGrantForm } from '../request-grant-form';

vi.mock('../api', () => ({
  client: {
    netbirdRequestGrant: vi.fn(),
  },
}));

const requestGrantMock = vi.mocked(client.netbirdRequestGrant);
const writeTextMock = vi.fn();

const ZONE_ID = '33333333-3333-4333-8333-333333333333';
const SETUP_KEY = 'nb-setup-key-secret';
const ZONE: NetbirdZoneSummary = { id: ZONE_ID, name: 'zone-a', organizationName: 'Tenant', deletedAt: null };

function grantResponse(): { status: 200; body: GrantResponse; headers: Headers } {
  return {
    status: 200,
    body: {
      id: '11111111-1111-4111-8111-111111111111',
      zoneId: ZONE_ID,
      setupKey: SETUP_KEY,
      expiresAt: new Date('2099-01-01T00:00:00Z'),
    },
    headers: new Headers(),
  };
}

async function submitValidRequest(onGranted = vi.fn()) {
  requestGrantMock.mockResolvedValueOnce(grantResponse());
  render(<RequestGrantForm zone={ZONE} onGranted={onGranted} />);
  fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));
  await screen.findByLabelText('Setup key');
  return onGranted;
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
});

describe('RequestGrantForm', () => {
  it('mints a grant for the selected zone, shows the setup key once, and fires the callback', async () => {
    const onGranted = await submitValidRequest();

    expect(requestGrantMock).toHaveBeenCalledExactlyOnceWith({ body: { zoneId: ZONE_ID, ttlHours: 24 } });
    expect(screen.getByLabelText<HTMLInputElement>('Setup key').value).toBe(SETUP_KEY);
    expect(screen.getByText('Setup key for zone-a')).toBeDefined();
    expect(onGranted).toHaveBeenCalledTimes(1);
  });

  it('cannot submit until an active zone is selected', () => {
    render(<RequestGrantForm zone={null} onGranted={vi.fn()} />);

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Request grant' }).disabled).toBe(true);
    expect(screen.getByText('Select an active zone to request access to it.')).toBeDefined();
  });

  it("blocks submission with a clear error when the duration is below NetBird's 24-hour floor, rather than silently clamping it", async () => {
    render(<RequestGrantForm zone={ZONE} onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Duration (hours)'), { target: { value: '23' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByText(
      'Grants must last at least 24 hours — NetBird setup keys require a minimum 24-hour expiration.',
    );
    expect(requestGrantMock).not.toHaveBeenCalled();
  });

  it('submits a request for a longer duration unchanged', async () => {
    requestGrantMock.mockResolvedValueOnce(grantResponse());
    render(<RequestGrantForm zone={ZONE} onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Duration (hours)'), { target: { value: '72' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByLabelText('Setup key');
    expect(requestGrantMock).toHaveBeenCalledExactlyOnceWith({ body: { zoneId: ZONE_ID, ttlHours: 72 } });
  });

  it('surfaces the hub message on 403 without showing a key', async () => {
    requestGrantMock.mockResolvedValueOnce({
      status: 403,
      body: { message: 'This action is restricted to the instance operator' },
      headers: new Headers(),
    });
    render(<RequestGrantForm zone={ZONE} onGranted={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByText('This action is restricted to the instance operator');
    expect(screen.queryByLabelText('Setup key')).toBeNull();
  });

  it('copies the setup key to the clipboard and flips the button to Copied', async () => {
    writeTextMock.mockResolvedValueOnce(undefined);
    await submitValidRequest();

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await screen.findByRole('button', { name: 'Copied' });
    expect(writeTextMock).toHaveBeenCalledExactlyOnceWith(SETUP_KEY);
  });

  it('shows the manual-copy error when the clipboard write is rejected', async () => {
    writeTextMock.mockRejectedValueOnce(new Error('denied'));
    await submitValidRequest();

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    await screen.findByText('Could not copy to the clipboard — select the key and copy it manually.');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDefined();
  });
});
