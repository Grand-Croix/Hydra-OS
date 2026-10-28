import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { COLOR_PALETTE, ColorPicker, hexToHsv, hsvToHex, parseHexColor } from '../color-picker';

Element.prototype.scrollIntoView = vi.fn();

describe('parseHexColor', () => {
  it('normalizes to bare lowercase hex and rejects incomplete input', () => {
    expect(parseHexColor('#FF0000')).toBe('ff0000');
    expect(parseHexColor(' 9e9e9e ')).toBe('9e9e9e');
    expect(parseHexColor('#ff00')).toBeNull();
    expect(parseHexColor('red')).toBeNull();
    expect(parseHexColor('')).toBeNull();
  });
});

describe('hsv conversion', () => {
  it.each(COLOR_PALETTE.map((entry) => entry.hex))('round-trips %s through hsv', (hex) => {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it('maps primaries to their hue', () => {
    expect(hexToHsv('ff0000')).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv('00ff00').h).toBe(120);
    expect(hexToHsv('0000ff').h).toBe(240);
    expect(hexToHsv('000000')).toEqual({ h: 0, s: 0, v: 0 });
  });
});

describe('ColorPicker', () => {
  it('shows the current color with its palette name and emits a picked swatch as bare hex', () => {
    const onChange = vi.fn();
    render(<ColorPicker value="#f44336" onChange={onChange} />);

    const trigger = screen.getByRole('button', { name: /#f44336/ });
    expect(trigger).toHaveTextContent('Red');
    fireEvent.click(trigger);

    expect(screen.getAllByRole('option')).toHaveLength(COLOR_PALETTE.length);
    expect(screen.getByRole('option', { name: 'Red' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('slider', { name: 'Hue' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'Blue' }));
    expect(onChange).toHaveBeenCalledWith('2196f3');
  });

  it('accepts a typed hex once complete and clears back to empty', () => {
    const onChange = vi.fn();
    render(<ColorPicker value="4caf50" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /#4caf50/ }));

    const hex = screen.getByLabelText('Hex color');
    fireEvent.change(hex, { target: { value: '#1E90' } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(hex, { target: { value: '#1E90FF' } });
    expect(onChange).toHaveBeenCalledWith('1e90ff');

    fireEvent.click(screen.getByRole('button', { name: /Clear/ }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('keeps one tab stop in the palette and moves selection with the arrow keys', () => {
    const onChange = vi.fn();
    render(<ColorPicker value="f44336" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /#f44336/ }));

    const options = screen.getAllByRole('option');
    expect(options.filter((option) => option.tabIndex === 0)).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'Red' })).toHaveAttribute('tabindex', '0');

    const red = COLOR_PALETTE.findIndex((entry) => entry.hex === 'f44336');
    fireEvent.keyDown(screen.getByRole('listbox', { name: 'Palette' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith(COLOR_PALETTE[red + 1]?.hex);
  });

  it('reads "No color" when empty', () => {
    render(<ColorPicker value="" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /No color/ })).toBeInTheDocument();
  });
});
