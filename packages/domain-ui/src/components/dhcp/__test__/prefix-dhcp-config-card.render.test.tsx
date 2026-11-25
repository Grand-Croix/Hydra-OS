import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrefixDhcpConfigCard } from '../prefix-dhcp-config-card';
import { authoritativeConfig, fakeDhcpApi, renderWithDhcp } from './fake-dhcp-api';

function renderCard(prefixConfig: () => Promise<typeof authoritativeConfig>) {
  return renderWithDhcp(
    <PrefixDhcpConfigCard prefixId="p1" canEdit />,
    fakeDhcpApi({ prefixConfig: vi.fn(prefixConfig) }),
  );
}

afterEach(cleanup);

describe('PrefixDhcpConfigCard render', () => {
  it('shows skeleton while config is loading', () => {
    const { container } = renderCard(() => new Promise(() => {}));
    expect(container.querySelector('.h-64')).toBeInTheDocument();
  });

  it('shows the error state without the form when the config query fails', async () => {
    renderCard(() => Promise.reject(new Error('boom')));
    expect(await screen.findByText('Failed to load DHCP config. Refresh to retry.')).toBeInTheDocument();
    expect(screen.queryByText('Save DHCP Config')).not.toBeInTheDocument();
  });

  it('shows the error state without the form on a non-200 response', async () => {
    renderCard(() => Promise.reject({ status: 404, body: { message: 'not found' } }));
    expect(await screen.findByText('Failed to load DHCP config. Refresh to retry.')).toBeInTheDocument();
    expect(screen.queryByText('Save DHCP Config')).not.toBeInTheDocument();
  });

  it('renders the form once config loads', async () => {
    renderCard(() => Promise.resolve(authoritativeConfig));
    expect(await screen.findByText('Save DHCP Config')).toBeInTheDocument();
    expect(screen.queryByText('Failed to load DHCP config. Refresh to retry.')).not.toBeInTheDocument();
  });
});
