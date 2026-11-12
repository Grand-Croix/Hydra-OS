import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import pg from 'pg';

import { getErrorMessage } from '../common/error-utils';

const databasePackageDir = path.resolve(__dirname, '../../../../packages/database');
const prismaCli = createRequire(path.join(databasePackageDir, 'package.json')).resolve('prisma/build/index.js');

export interface FreshDatabase {
  url: string;
  drop(): Promise<void>;
}

async function isReachable(serverUrl: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: serverUrl, connectionTimeoutMillis: 2_000 });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => undefined);
  }
}

function toServerUrl(raw: string): string {
  const url = new URL(raw);
  url.pathname = '/postgres';
  return url.toString();
}

async function startDockerPostgres(): Promise<{ serverUrl: string; containerId: string }> {
  const run = spawnSync(
    'docker',
    [
      'run',
      '-d',
      '--rm',
      '-e',
      'POSTGRES_PASSWORD=postgres',
      '-e',
      'POSTGRES_USER=postgres',
      '-e',
      'POSTGRES_DB=postgres',
      '-p',
      '127.0.0.1:0:5432',
      'postgres:16-alpine',
    ],
    { encoding: 'utf8' },
  );
  if (run.status !== 0) {
    throw new Error(
      `unable to start Docker Postgres for integration test: ${run.stderr || getErrorMessage(run.error)}`,
    );
  }
  const containerId = run.stdout.trim();
  const portOut = execFileSync('docker', ['port', containerId, '5432/tcp'], { encoding: 'utf8' });
  const port = portOut.split('\n')[0]?.split(':').pop()?.trim();
  const serverUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres`;

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (await isReachable(serverUrl)) return { serverUrl, containerId };
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  spawnSync('docker', ['stop', containerId]);
  throw new Error('Docker Postgres did not become ready in time');
}

export async function createFreshDatabase(prefix: string): Promise<FreshDatabase> {
  let serverUrl: string;
  let containerId: string | undefined;
  const provided = process.env.E2E_DATABASE_SERVER_URL ?? process.env.DATABASE_URL;
  if (provided && (await isReachable(toServerUrl(provided)))) {
    serverUrl = toServerUrl(provided);
  } else {
    ({ serverUrl, containerId } = await startDockerPostgres());
  }

  const name = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;

  const drop = async (): Promise<void> => {
    const cleanup = new pg.Client({ connectionString: serverUrl });
    try {
      await cleanup.connect();
      await cleanup.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [name],
      );
      await cleanup.query(`DROP DATABASE IF EXISTS "${name}"`);
    } finally {
      await cleanup.end().catch(() => undefined);
      if (containerId) spawnSync('docker', ['stop', containerId]);
    }
  };

  try {
    const admin = new pg.Client({ connectionString: serverUrl });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE "${name}"`);
    } finally {
      await admin.end();
    }
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: databasePackageDir,
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: 'pipe',
    });
  } catch (error) {
    await drop().catch(() => undefined);
    throw error;
  }

  return { url: url.toString(), drop };
}
