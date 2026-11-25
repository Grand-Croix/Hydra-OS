// proves AppModule registers the secret response interceptor app-wide, so a handler marked with the decorator loses its ETag in every module.
import 'reflect-metadata';
import type { Provider } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SecretResponseInterceptor } from '../common/secret-response.interceptor';

function registersInterceptor(provider: Provider): boolean {
  return (
    typeof provider === 'object' &&
    provider !== null &&
    'provide' in provider &&
    provider.provide === APP_INTERCEPTOR &&
    'useClass' in provider &&
    provider.useClass === SecretResponseInterceptor
  );
}

describe('AppModule secret response interceptor', () => {
  const savedEnv = { ...process.env };

  beforeAll(() => {
    process.env.NODE_ENV = 'test';
    const urlKeys = ['DATABASE_URL', 'REDIS_URL', 'BASE_URL', 'S3_ENDPOINT_URL'];
    const plainKeys = [
      'HH_ENV',
      'HYDRAOS_HUB_PRIVATE_KEY',
      'S3_ACCESS_KEY_ID',
      'S3_BUCKET',
      'S3_SECRET_ACCESS_KEY',
      'BETTER_AUTH_SECRET',
      'DEVICE_TOKEN_PEPPER',
    ];
    for (const k of urlKeys) {
      process.env[k] ??= k === 'DATABASE_URL' ? 'postgresql://stub:stub@localhost:5432/stub' : 'http://localhost';
    }
    process.env.REDIS_URL = 'redis://localhost:6379';
    for (const k of plainKeys) process.env[k] ??= 'stub';
  });

  afterAll(() => {
    process.env = savedEnv;
  });

  it('provides the interceptor as an app-wide interceptor', { timeout: 60_000 }, async () => {
    const { AppModule } = await import('../app.module');
    const providers: Provider[] = Reflect.getMetadata('providers', AppModule) ?? [];

    expect(providers.some(registersInterceptor)).toBe(true);
  });
});
