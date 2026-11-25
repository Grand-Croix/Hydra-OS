// Proves the trace header: completion badge in meta, the app's origin facts, then segment count and total length.
import type { DcimCableTrace } from '@repo/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { CableTraceView } from '../cable-trace-view';

const origin: DcimCableTrace['origin'] = {
  port: { id: '6c2b9f1e-0d4a-4b7e-9a51-3f8e2d1c0b7a', name: 'eth0', type: 'INTERFACE' },
  device: null,
  circuit: null,
};

const trace = (over: Partial<DcimCableTrace> = {}): DcimCableTrace => ({
  origin,
  complete: true,
  stopReason: 'endpoint',
  segments: [],
  hops: [],
  totalLengthM: null,
  lengthDefinitive: true,
  relatedPaths: [],
  ...over,
});

const renderView = (value: DcimCableTrace) =>
  render(
    <CableTraceView
      trace={value}
      endChips={(end) => ({ device: end.port.name, port: end.port.name })}
      originFacts={(end) => <span>origin {end.port.name}</span>}
      hopPortChip={(_kind, port) => port.name}
      circuitChip={(circuit) => circuit.cid}
      onOpenCable={vi.fn()}
    />,
  );

describe('CableTraceView header', () => {
  it('shows a completed trace with the origin facts and the segment count', () => {
    renderView(trace());
    expect(screen.getByText('Trace completed')).toBeInTheDocument();
    expect(screen.getByText('origin eth0')).toBeInTheDocument();
    expect(screen.getAllByText('Segments')[0].parentElement).toHaveTextContent(/^Segments0$/);
  });

  it('marks an incomplete trace and leaves out an unknown length', () => {
    renderView(trace({ complete: false, stopReason: 'notCabled' }));
    expect(screen.getAllByText('Incomplete')[0]).toBeInTheDocument();
    expect(screen.queryByText('Total length')).toBeNull();
  });
});
