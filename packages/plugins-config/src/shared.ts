// packages that carry identity or state the hub gives its plugins; an operator-root plugin must load the hub's copy.
// browser marks the web build's dedupe set; zod stays off it because zod 4 is also in the tree.
const SHARED = [
  { name: '@hydrahost/plugin-sdk', browser: true },
  { name: '@nestjs/axios', browser: false },
  { name: '@nestjs/bullmq', browser: false },
  { name: '@nestjs/common', browser: false },
  { name: '@nestjs/config', browser: false },
  { name: '@nestjs/core', browser: false },
  { name: '@nestjs/event-emitter', browser: false },
  { name: '@nestjs/microservices', browser: false },
  { name: '@nestjs/platform-express', browser: false },
  { name: '@nestjs/schedule', browser: false },
  { name: '@nestjs/serve-static', browser: false },
  { name: '@nestjs/swagger', browser: false },
  { name: '@nestjs/throttler', browser: false },
  { name: '@tanstack/react-query', browser: true },
  { name: '@tanstack/react-router', browser: true },
  { name: '@ts-rest/core', browser: false },
  { name: '@ts-rest/nest', browser: false },
  { name: '@ts-rest/open-api', browser: false },
  { name: '@ts-rest/react-query', browser: true },
  { name: 'react', browser: true },
  { name: 'react-dom', browser: true },
  { name: 'reflect-metadata', browser: false },
  { name: 'rxjs', browser: false },
  { name: 'zod', browser: false },
] as const;

export const SHARED_PACKAGES: readonly string[] = SHARED.map((entry) => entry.name);

export const BROWSER_SHARED_PACKAGES: readonly string[] = SHARED.filter((entry) => entry.browser).map(
  (entry) => entry.name,
);

// a root install holds nothing in these scopes, so a scoped package missing from the list cannot load a second copy.
export const SHARED_SCOPES: readonly string[] = ['@nestjs/', '@ts-rest/'];
