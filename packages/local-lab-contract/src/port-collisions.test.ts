import { describe, expect, it } from 'vitest';

import { portCollisions } from './port-collisions';

describe('portCollisions', () => {
  it('names the listener that already holds the port', () => {
    const thanosHttp = { key: 'thanosHttp', label: 'Thanos HTTP', port: 10902 };

    expect(portCollisions([{ key: 'mailpitWeb', label: 'Mailpit web', port: 10902 }], [thanosHttp])).toEqual({
      mailpitWeb: thanosHttp,
    });
  });

  it('lets two keys swap ports in one save', () => {
    const proposed = [
      { key: 'a', label: 'A', port: 2000 },
      { key: 'b', label: 'B', port: 1000 },
    ];

    expect(portCollisions(proposed, [])).toEqual({});
  });

  it('names both editable ports that land on one number', () => {
    const a = { key: 'a', label: 'A', port: 3000 };
    const b = { key: 'b', label: 'B', port: 3000 };

    expect(portCollisions([a, b], [])).toEqual({ a: b, b: a });
  });

  it('returns nothing when every port is distinct', () => {
    expect(
      portCollisions(
        [
          { key: 'a', label: 'A', port: 1000 },
          { key: 'b', label: 'B', port: 2000 },
        ],
        [{ key: 'c', label: 'C', port: 3000 }],
      ),
    ).toEqual({});
  });
});
