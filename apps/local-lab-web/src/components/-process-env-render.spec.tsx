// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProcessEnv } from '@/contract';
import { ProcessEnvPane } from './process-env';

const { lab } = vi.hoisted(() => ({
  lab: { env: undefined as { status: number; body: ProcessEnv } | undefined },
}));

vi.mock('@/lib/api', () => ({
  tsr: { getProcessEnv: { useQuery: () => ({ data: lab.env, error: null, isPending: false }) } },
}));

afterEach(cleanup);

describe('ProcessEnvPane live badge', () => {
  it('names the live pid and comm in the live badge title', () => {
    lab.env = { status: 200, body: { name: 'spoke', source: 'live', livePid: 104, liveComm: 'node', vars: [] } };

    render(<ProcessEnvPane name="spoke" />);

    const title = screen.getByText('live').getAttribute('title') ?? '';
    expect(title).toContain('/proc/104/environ');
    expect(title).toContain('node');
  });
});
