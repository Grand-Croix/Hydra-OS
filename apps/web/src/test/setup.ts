import '@testing-library/jest-dom/vitest';

import { configure } from '@testing-library/react';

// waitFor and findBy default to 1000 ms, which a router that lazy-loads its route modules misses on a busy ci runner
configure({ asyncUtilTimeout: 10_000 });

// jsdom has no ResizeObserver; HeaderFacts observes its strip to round the outer corners.
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
};
