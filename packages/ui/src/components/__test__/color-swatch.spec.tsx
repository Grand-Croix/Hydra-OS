import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ColorSwatch, cssColor } from '../color-swatch';

describe('cssColor', () => {
  it('prefixes bare hex, keeps prefixed hex, drops empty', () => {
    expect(cssColor('9e9e9e')).toBe('#9e9e9e');
    expect(cssColor('#ff0000')).toBe('#ff0000');
    expect(cssColor(null)).toBeUndefined();
    expect(cssColor('')).toBeUndefined();
  });
});

describe('ColorSwatch', () => {
  it('renders the dot in the normalized color with the hex text', () => {
    render(<ColorSwatch color="9e9e9e" />);
    expect(screen.getByText('#9e9e9e')).toBeInTheDocument();
  });

  it('drops the text when compact', () => {
    render(<ColorSwatch color="#9e9e9e" compact />);
    expect(screen.queryByText('#9e9e9e')).toBeNull();
  });
});
