// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlanCatalog } from '@/contract';

const { catalog } = vi.hoisted(() => {
  const plan = { name: 'bring-up', steps: [{ step: 'power-on' }, { step: 'collect' }] };
  const body: PlanCatalog = {
    steps: [
      { id: 'power-on', label: 'Power on', params: [] },
      { id: 'collect', label: 'Collect', params: [] },
    ],
    presets: [{ id: 'bring-up', plan }],
    fullSuite: plan,
  };
  return { catalog: { data: { status: 200, body } } };
});

vi.mock('@/lib/api', () => ({
  tsr: {
    getPlanCatalog: { useQuery: () => catalog },
    getFleetConfig: { useQuery: () => ({ data: undefined }) },
  },
}));

import { PlanPicker } from './plan-picker';

describe('PlanPicker', () => {
  afterEach(cleanup);

  it("names each row's move and remove buttons after the step", () => {
    render(<PlanPicker initialNode={0} onClose={() => {}} onRun={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'bring-up' }));

    expect(screen.getByRole('button', { name: 'Move Power on down' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move Collect up' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Collect' })).toBeTruthy();
  });
});
