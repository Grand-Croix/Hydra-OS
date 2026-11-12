import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DiagnosticDataView } from '../diagnostic-data-view';

const report = [
  '# brokkr-support: fallen-gpu',
  '',
  '## Verdict',
  '',
  '**GPU at `0000:18:00.0` has fallen off the PCIe bus.**',
  '',
  '| BDF | Slot | Link |',
  '|---|---|---|',
  '| 0000:18:00.0 | 3 | down |',
].join('\n');

const brokkrSupportPayload = {
  source: 'brokkr-support',
  playbook: 'fallen-gpu',
  hostname: 'gpu-node-07',
  collected_at: '2026-10-12T21:14:05Z',
  verdict_level: 'fail',
  errors: ['GPU at 0000:18:00.0 has fallen off the PCIe bus.'],
  report_markdown: report,
};

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsText(blob);
  });
}

const writeText = vi.fn<(value: string) => Promise<void>>();
const createObjectURL = vi.fn<(blob: Blob) => string>();

describe('DiagnosticDataView', () => {
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    createObjectURL.mockReset().mockReturnValue('blob:report');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('copies the report markdown, not the raw json payload', async () => {
    render(<DiagnosticDataView data={brokkrSupportPayload} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });

    expect(writeText).toHaveBeenCalledWith(report);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('downloads the report as a markdown file named after the playbook, host and collection time', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<DiagnosticDataView data={brokkrSupportPayload} />);

    fireEvent.click(screen.getByRole('button', { name: 'Download' }));

    const anchor = click.mock.contexts[0];
    expect(anchor).toBeInstanceOf(HTMLAnchorElement);
    expect(anchor instanceof HTMLAnchorElement && anchor.download).toBe(
      'brokkr-support-fallen-gpu-gpu-node-07-2026-10-12T211405Z.md',
    );
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe('text/markdown;charset=utf-8');
    expect(blob && (await readBlob(blob))).toBe(report);
  });

  it('renders a brokkr-support report as formatted markdown instead of a raw string field', () => {
    render(<DiagnosticDataView data={brokkrSupportPayload} />);

    expect(screen.getByRole('heading', { name: 'Verdict' })).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Slot' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: 'down' })).toBeInTheDocument();
    expect(screen.queryByText('Report Markdown')).not.toBeInTheDocument();
    expect(screen.getByText('fallen-gpu')).toBeInTheDocument();
  });

  it('never renders raw html from a customer-submitted report', () => {
    const { container } = render(
      <DiagnosticDataView
        data={{ ...brokkrSupportPayload, report_markdown: '<img src="x" onerror="alert(1)"><script>alert(2)</script>' }}
      />,
    );

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });

  it('keeps report_markdown as a plain field for payloads from other sources', () => {
    render(<DiagnosticDataView data={{ source: 'gpu-burn', report_markdown: '## Not a brokkr-support report' }} />);

    expect(screen.queryByRole('heading', { name: 'Not a brokkr-support report' })).not.toBeInTheDocument();
    expect(screen.getByText('Report Markdown')).toBeInTheDocument();
  });
});
