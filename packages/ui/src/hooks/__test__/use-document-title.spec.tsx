import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';

import { setDocumentTitleSuffix, useDocumentTitle } from '../use-document-title';

function Titled({ title, children }: { title: string; children?: ReactNode }) {
  useDocumentTitle(title);
  return <>{children}</>;
}

describe('useDocumentTitle', () => {
  beforeEach(() => {
    setDocumentTitleSuffix('BoSS');
    document.title = 'Base';
  });

  it('keeps the nested page title over the layout title on a fresh mount', () => {
    const { unmount } = render(
      <Titled title="Servers">
        <Titled title="cpu-1 - Discovery Runs" />
      </Titled>,
    );
    expect(document.title).toBe('cpu-1 - Discovery Runs | BoSS');
    unmount();
  });

  it('gives the title to a page that mounts or changes under an already-mounted layout', () => {
    const { rerender, unmount } = render(
      <Titled title="Servers">
        <Titled key="overview" title="cpu-1" />
      </Titled>,
    );
    rerender(
      <Titled title="Servers">
        <Titled key="runs" title="cpu-1 - Discovery Runs" />
      </Titled>,
    );
    expect(document.title).toBe('cpu-1 - Discovery Runs | BoSS');

    rerender(
      <Titled title="Servers">
        <Titled key="runs" title="cpu-2 - Discovery Runs" />
      </Titled>,
    );
    expect(document.title).toBe('cpu-2 - Discovery Runs | BoSS');
    unmount();
  });

  it('falls back to the layout title when the nested page unmounts, then to the base title', () => {
    const { rerender, unmount } = render(
      <Titled title="Servers">
        <Titled title="cpu-1 - Discovery Runs" />
      </Titled>,
    );
    rerender(<Titled title="Servers" />);
    expect(document.title).toBe('Servers | BoSS');

    unmount();
    expect(document.title).toBe('Base');
  });
});
