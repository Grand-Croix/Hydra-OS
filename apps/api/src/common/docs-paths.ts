export const API_DOCS_PATHS = {
  swaggerV1: '/api/v1/swagger',
  swagger: '/api/swagger',
  redocV1: '/api/v1/redoc',
  redoc: '/api/redoc',
} as const;

/** each route that `registerApiDocs` mounts on the HTTP adapter, outside the module tree that Nest reports */
export const API_DOCS_ROUTES: readonly { method: string; path: string }[] = [
  ...[API_DOCS_PATHS.swaggerV1, API_DOCS_PATHS.swagger].flatMap((swagger) => [
    swagger,
    `${swagger}/{*path}`,
    `${swagger}-json`,
    `${swagger}-yaml`,
  ]),
  API_DOCS_PATHS.redocV1,
  API_DOCS_PATHS.redoc,
].map((path) => ({ method: 'GET', path }));
