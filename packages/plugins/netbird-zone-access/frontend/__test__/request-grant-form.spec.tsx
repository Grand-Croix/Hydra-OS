import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

function grantResponse() {
  return {
    status: 200 as const,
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
  render(<RequestGrantForm onGranted={onGranted} />);
  fireEvent.change(screen.getByLabelText('Zone ID'), { target: { value: ZONE_ID } });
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
  it('mints a grant, shows the setup key once, resets the form, and fires the callback', async () => {
    const onGranted = await submitValidRequest();

    expect(requestGrantMock).toHaveBeenCalledExactlyOnceWith({ body: { zoneId: ZONE_ID, ttlHours: 24 } });
    expect(screen.getByLabelText<HTMLInputElement>('Setup key').value).toBe(SETUP_KEY);
    expect(screen.getByLabelText<HTMLInputElement>('Zone ID').value).toBe('');
    expect(onGranted).toHaveBeenCalledTimes(1);
  });

  it('blocks submission with the zod message when the zone id is not a UUID', async () => {
    render(<RequestGrantForm onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Zone ID'), { target: { value: 'not-a-uuid' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByText('Enter a valid zone UUID.');
    expect(requestGrantMock).not.toHaveBeenCalled();
  });

  it('blocks submission with a clear error when the duration is below NetBird\'s 24-hour floor, rather than silently clamping it', async () => {
    render(<RequestGrantForm onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Zone ID'), { target: { value: ZONE_ID } });
    fireEvent.change(screen.getByLabelText('Duration (hours)'), { target: { value: '23' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByText(
      'Grants must last at least 24 hours — NetBird setup keys require a minimum 24-hour expiration.',
    );
    expect(requestGrantMock).not.toHaveBeenCalled();
  });

  it('submits a request for exactly the 24-hour floor unchanged', async () => {
    requestGrantMock.mockResolvedValueOnce(grantResponse());
    render(<RequestGrantForm onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Zone ID'), { target: { value: ZONE_ID } });
    fireEvent.change(screen.getByLabelText('Duration (hours)'), { target: { value: '24' } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByLabelText('Setup key');
    expect(requestGrantMock).toHaveBeenCalledExactlyOnceWith({ body: { zoneId: ZONE_ID, ttlHours: 24 } });
  });

  it('surfaces the permission message on 403 without showing a key', async () => {
    requestGrantMock.mockResolvedValueOnce({ status: 403, body: undefined, headers: new Headers() });
    render(<RequestGrantForm onGranted={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Zone ID'), { target: { value: ZONE_ID } });
    fireEvent.click(screen.getByRole('button', { name: 'Request grant' }));

    await screen.findByText('You are not permitted to request access for this zone.');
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
