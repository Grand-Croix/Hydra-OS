import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

describe('zone-controller telemetry import order', () => {
  const mainSource = readFileSync(join(__dirname, '..', '..', 'main.ts'), 'utf8');

  it("main.ts imports './telemetry/init' before every other app import", () => {
    const importSpecifiers = [...mainSource.matchAll(/^import\s+(?:[^'\n]*from\s+)?'([^']+)'/gm)]
      .map((match) => match[1])
      .filter((specifier) => specifier !== undefined);
    const telemetryIndex = importSpecifiers.indexOf('./telemetry/init');
    expect(telemetryIndex).toBeGreaterThanOrEqual(0);
    for (const specifier of importSpecifiers.slice(0, telemetryIndex)) {
      expect(specifier).toBe('reflect-metadata');
    }
  });
});
