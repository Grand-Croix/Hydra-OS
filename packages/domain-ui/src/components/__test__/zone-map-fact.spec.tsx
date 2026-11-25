import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ZoneMapFact } from '../zone-map-fact';

afterEach(cleanup);

describe('ZoneMapFact', () => {
  it('links the coordinates to OpenStreetMap', () => {
    render(<ZoneMapFact address={{ latitude: 33.4484, longitude: -112.074 }} />);
    expect(screen.getByRole('link', { name: /Map/ })).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/?mlat=33.4484&mlon=-112.074#map=16/33.4484/-112.074',
    );
  });

  it.each([
    ['no address', null],
    ['no coordinates', { latitude: null, longitude: null }],
    ['the 0,0 placeholder', { latitude: 0, longitude: 0 }],
  ])('renders nothing for %s', (_, address) => {
    const { container } = render(<ZoneMapFact address={address} />);
    expect(container).toBeEmptyDOMElement();
  });
});
