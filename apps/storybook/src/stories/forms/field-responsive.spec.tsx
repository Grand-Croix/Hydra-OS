import { composeStories } from '@storybook/react-vite';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import * as stories from './field.stories';

const { Responsive, Vertical } = composeStories(stories);

// Tailwind's default --container-md, the width at which orientation="responsive" flips to a row.
const MD_CONTAINER_REM = 28;

// Fixed `w-N` widths (N * 0.25rem) on the wrappers that enclose the first field-group container.
function fixedWidthsAroundFieldGroup(markup: string): number[] {
  const before = markup.slice(0, markup.indexOf('data-slot="field-group"'));
  return [...before.matchAll(/class="([^"]*)"/g)].flatMap(([, classes]) =>
    [...classes.matchAll(/(?:^|\s)w-(\d+)(?=\s|$)/g)].map(([, n]) => Number.parseInt(n, 10) * 0.25),
  );
}

describe('Field stories', () => {
  it('lets the Responsive field-group container grow past the @md breakpoint', () => {
    const markup = renderToStaticMarkup(<Responsive />);
    expect(markup).toContain('data-slot="field-group"');
    expect(fixedWidthsAroundFieldGroup(markup).filter((rem) => rem < MD_CONTAINER_REM)).toEqual([]);
    expect(Responsive.parameters.layout).toBe('padded');
  });

  it('keeps the other stories in the fixed 24rem column', () => {
    expect(renderToStaticMarkup(<Vertical />)).toContain('class="w-96"');
  });
});
