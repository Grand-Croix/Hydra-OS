import { describe, expect, it } from 'vitest';

import {
  DEFAULT_BROWSER_GRACE_MS,
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  DEFAULT_MAX_LIFETIME_SECONDS,
  HIGH_WATERMARK_BYTES,
  MAX_BROWSER_GRACE_MS,
  MAX_CONSOLE_DIMENSION,
  MIN_BROWSER_GRACE_MS,
  RESUME_WATERMARK_BYTES,
} from '../index.js';

// The agent, relay and browser each hard-wire these; pin them so one side cannot drift alone.
describe('console-protocol constants', () => {
  it('pins MAX_CONSOLE_DIMENSION as the PTY geometry ceiling', () => {
    expect(MAX_CONSOLE_DIMENSION).toBe(0xffff);
  });

  it('pins the back-pressure watermarks with resume strictly below high', () => {
    expect(HIGH_WATERMARK_BYTES).toBe(500_000);
    expect(RESUME_WATERMARK_BYTES).toBe(125_000);
    expect(RESUME_WATERMARK_BYTES).toBeLessThan(HIGH_WATERMARK_BYTES);
  });

  it('pins the session timeouts with idle strictly below lifetime', () => {
    expect(DEFAULT_IDLE_TIMEOUT_SECONDS).toBe(900);
    expect(DEFAULT_MAX_LIFETIME_SECONDS).toBe(14_400);
    expect(DEFAULT_IDLE_TIMEOUT_SECONDS).toBeLessThan(DEFAULT_MAX_LIFETIME_SECONDS);
  });

  it('pins the browser grace default inside its clamp band', () => {
    expect(DEFAULT_BROWSER_GRACE_MS).toBe(45_000);
    expect(MIN_BROWSER_GRACE_MS).toBe(30_000);
    expect(MAX_BROWSER_GRACE_MS).toBe(60_000);
    expect(DEFAULT_BROWSER_GRACE_MS).toBeGreaterThanOrEqual(MIN_BROWSER_GRACE_MS);
    expect(DEFAULT_BROWSER_GRACE_MS).toBeLessThanOrEqual(MAX_BROWSER_GRACE_MS);
  });
});
