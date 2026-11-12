import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { WEB_DIST_DIR } from '../web-dist-dir';

describe('WEB_DIST_DIR', () => {
  it('names the web bundle beside the api app, as ServeStaticModule read it before', () => {
    expect(WEB_DIST_DIR).toBe(join(__dirname, '..', '..', '..', 'web', 'dist'));
  });
});
