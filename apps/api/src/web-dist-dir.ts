import { join } from 'path';

// resolved from this file's directory, so it must stay beside app.module.ts for the compiled dist/ layout.
export const WEB_DIST_DIR = join(__dirname, '../..', 'web', 'dist');
