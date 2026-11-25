// Proves HeaderFacts rounds only the outline corners of a wrapped strip and keeps six boxes on one line. jsdom has no layout,
// so each box carries its position in data-x / data-y / data-w and the offset getters read them.
import { render, waitFor } from '@testing-library/react';
import { Hash } from 'lucide-react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { HeaderFact } from '../header-fact';
import { HEADER_FACT_CORNERS, HEADER_FACTS_PER_LINE, HeaderFacts } from '../page-header';

const offset = (key: string) => ({
  configurable: true,
  get(this: HTMLElement) {
    return Number(this.dataset[key] ?? 0);
  },
});
const originals = ['offsetLeft', 'offsetTop', 'offsetWidth'].map(
  (name) => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const,
);

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', offset('x'));
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', offset('y'));
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offset('w'));
});

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, name, descriptor);
  }
});

const box = (id: string, x: number, y: number, w = 200) => (
  <div key={id} data-testid={id} data-x={x} data-y={y} data-w={w} />
);

function corners(id: string, container: HTMLElement) {
  const el = container.querySelector(`[data-testid="${id}"]`);
  if (el === null) throw new Error(`missing box ${id}`);
  return HEADER_FACT_CORNERS.filter((corner) => el.hasAttribute(corner));
}

describe('HeaderFacts corners', () => {
  it('rounds the four ends of a single row and squares the joins', () => {
    const { container } = render(<HeaderFacts>{[box('a', 0, 0), box('b', 200, 0), box('c', 400, 0)]}</HeaderFacts>);
    expect(corners('a', container)).toEqual(['data-tl', 'data-bl']);
    expect(corners('b', container)).toEqual([]);
    expect(corners('c', container)).toEqual(['data-tr', 'data-br']);
  });

  it('rounds the bottom right of a row that reaches past a shorter last row', () => {
    const { container } = render(
      <HeaderFacts>{[box('a', 0, 0), box('b', 200, 0), box('c', 400, 0), box('d', 0, 80)]}</HeaderFacts>,
    );
    expect(corners('a', container)).toEqual(['data-tl']);
    expect(corners('c', container)).toEqual(['data-tr', 'data-br']);
    expect(corners('d', container)).toEqual(['data-bl', 'data-br']);
  });

  it('rounds the top right of a lower row that reaches past the row above', () => {
    const { container } = render(
      <HeaderFacts>{[box('a', 0, 0, 300), box('b', 0, 80), box('c', 200, 80), box('d', 400, 80)]}</HeaderFacts>,
    );
    expect(corners('a', container)).toEqual(['data-tl', 'data-tr']);
    expect(corners('d', container)).toEqual(['data-tr', 'data-br']);
  });

  it('re-marks the corners when a box arrives after the first render', async () => {
    const row = [box('a', 0, 0), box('b', 200, 0), box('c', 400, 0)];
    const { container, rerender } = render(<HeaderFacts>{row}</HeaderFacts>);
    rerender(<HeaderFacts>{[...row, box('d', 0, 80)]}</HeaderFacts>);

    await waitFor(() => expect(corners('d', container)).toEqual(['data-bl', 'data-br']));
    expect(corners('a', container)).toEqual(['data-tl']);
  });

  it('disconnects both observers on unmount', () => {
    const resize = vi.spyOn(ResizeObserver.prototype, 'disconnect');
    const mutation = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const { unmount } = render(<HeaderFacts>{[box('a', 0, 0)]}</HeaderFacts>);

    unmount();

    expect(resize).toHaveBeenCalledOnce();
    expect(mutation).toHaveBeenCalledOnce();
  });
});

describe('HeaderFacts line', () => {
  it('stops wrapping once HEADER_FACTS_PER_LINE boxes fit at their minimum width', () => {
    const { container } = render(
      <HeaderFacts>
        <HeaderFact label="Serial" icon={Hash}>
          SN-123
        </HeaderFact>
      </HeaderFacts>,
    );
    const strip = container.querySelector('.flex-wrap');
    const boxMinRem = Number(strip?.firstElementChild?.className.match(/\bsm:min-w-(\d+)\b/)?.[1]) / 4;
    const nowrapRem = Number(strip?.className.match(/@min-\[(\d+)rem\]\/facts:flex-nowrap/)?.[1]);

    expect(boxMinRem).toBeGreaterThan(0);
    expect(nowrapRem).toBe(HEADER_FACTS_PER_LINE * boxMinRem);
  });
});
