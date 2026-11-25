import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { UpdatePrefixDhcpConfig } from '@repo/api-client';

import { PrefixDhcpConfigCard } from '../prefix-dhcp-config-card';
import { authoritativeConfig, fakeDhcpApi, renderWithDhcp } from './fake-dhcp-api';

const updateConfig = vi.fn<(prefixId: string, body: UpdatePrefixDhcpConfig) => Promise<typeof authoritativeConfig>>();

function renderCard() {
  return renderWithDhcp(
    <PrefixDhcpConfigCard prefixId="p1" canEdit />,
    fakeDhcpApi({
      prefixConfig: vi.fn().mockResolvedValue(authoritativeConfig),
      updatePrefixConfig: updateConfig,
    }),
  );
}

async function saveAndCapture(): Promise<UpdatePrefixDhcpConfig> {
  fireEvent.click(await screen.findByRole('button', { name: 'Save DHCP Config' }));
  await waitFor(() => expect(updateConfig).toHaveBeenCalledTimes(1));
  return updateConfig.mock.calls[0][1];
}

afterEach(() => {
  cleanup();
  updateConfig.mockReset().mockResolvedValue(authoritativeConfig);
});

updateConfig.mockResolvedValue(authoritativeConfig);

describe('PrefixDhcpConfigCard gateway field', { timeout: 20_000 }, () => {
  it('shows the Gateway field prefilled with the current gatewayIp', async () => {
    renderCard();
    expect(await screen.findByRole('textbox', { name: 'Gateway' })).toHaveValue('10.0.0.77');
  });

  it('sends the new gatewayIp when the Gateway field changes', async () => {
    renderCard();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Gateway' }), { target: { value: '10.0.0.78' } });

    const body = await saveAndCapture();
    expect(body.gatewayIp).toBe('10.0.0.78');
  });

  it('a blank Gateway clears it with null', async () => {
    renderCard();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Gateway' }), { target: { value: '' } });

    const body = await saveAndCapture();
    expect(body.gatewayIp).toBeNull();
  });

  it('an untouched Gateway is omitted so the gateway is left unchanged', async () => {
    renderCard();
    fireEvent.change(await screen.findByRole('spinbutton', { name: 'Lease TTL (seconds)' }), {
      target: { value: '3600' },
    });

    const body = await saveAndCapture();
    expect(body).not.toHaveProperty('gatewayIp');
  });

  it('rejects a non-IPv4 gateway inline instead of submitting', async () => {
    renderCard();
    fireEvent.change(await screen.findByRole('textbox', { name: 'Gateway' }), { target: { value: 'not-an-ip' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save DHCP Config' }));

    await waitFor(() => expect(screen.getAllByText(/Must be a valid IPv4 address/).length).toBeGreaterThan(0));
    expect(updateConfig).not.toHaveBeenCalled();
  });

  it('renders read-only with no save button when the caller cannot edit', async () => {
    renderWithDhcp(
      <PrefixDhcpConfigCard prefixId="p1" canEdit={false} />,
      fakeDhcpApi({ prefixConfig: vi.fn().mockResolvedValue(authoritativeConfig) }),
    );

    expect(await screen.findByRole('textbox', { name: 'Gateway' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save DHCP Config' })).not.toBeInTheDocument();
  });
});
