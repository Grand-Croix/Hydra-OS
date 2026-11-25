import { OPERATING_SYSTEM_SLUG_PATTERN, type RouteVisibility } from '@repo/api-client';
import { isRecord } from '@repo/utils';
import { generateOpenApi } from '@ts-rest/open-api';
import { BRAND_NAME } from 'src/common/branding';
import { openApiOperationKey, publicContractOperationKeys } from 'src/common/public-openapi-routes';
import { getPluginIdForPath, mergedContract } from 'src/plugin-host/merged-contract';
import type { PrismaClient } from 'src/prisma/prisma.client';

const API_DESCRIPTION = `# Welcome to the ${BRAND_NAME} Platform API

The ${BRAND_NAME} API provides powerful, programmatic access to manage your infrastructure and deployments through a RESTful interface.

## Rate Limits

The API is rate limited to 100 requests per minute. If you exceed this limit, requests will return a 429 status code. Contact your ${BRAND_NAME} operator if you need a higher limit.

## Authentication

Requests require an API key except operations that declare no security requirement. Here's how to get started:

### Getting Your API Key

1. Sign in to your ${BRAND_NAME} account in the web app
2. Click on your organization name in the sidebar
3. Select the **API Keys** tab
   > Note: If you don't see the API Keys tab, contact your ${BRAND_NAME} operator for access
4. Click the **Create Key** button
5. Copy and securely store your API key

### Using Your API Key

To authenticate requests, include your API key in the request headers:

\`\`\`http
x-api-key: YOUR_API_KEY
\`\`\`
`;

const TAG_OVERRIDES: Record<string, string> = {
  sshkeys: 'SSH Keys',
  me: 'Authentication',
  // One concept, one section: the retired /bridges pair sits beside its published replacement so a
  // reader sees the deprecation next to the canonical route instead of in a stale second section.
  zctrls: 'Zone Controllers',
  bridges: 'Zone Controllers',
};

function deriveTagFromPath(path: string): string {
  const pluginId = getPluginIdForPath(path);
  if (pluginId) {
    return `Plugin: ${titleize(pluginId)}`;
  }
  const withoutPrefix = path.replace(/^\/api\/v\d+\/?/, '');
  const firstSegment = withoutPrefix.split('/')[0] || 'General';
  if (TAG_OVERRIDES[firstSegment]) {
    return TAG_OVERRIDES[firstSegment];
  }
  return titleize(firstSegment);
}

function titleize(segment: string): string {
  return segment
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function routeVisibility(metadata: unknown): RouteVisibility {
  if (!isRecord(metadata)) return 'internal';
  if (metadata.visibility === 'public' || metadata.visibility === 'internal') return metadata.visibility;
  return 'internal';
}

export async function generateApiDocument(
  prisma: PrismaClient | null,
  visibilityFilter: RouteVisibility[] = ['public'],
) {
  const anonymous = await publicContractOperationKeys();
  const doc = generateOpenApi(
    mergedContract,
    {
      info: {
        title: `${BRAND_NAME} API`,
        description: API_DESCRIPTION,
        version: '1.0.0',
      },
      servers: [
        {
          url: '/',
          description: 'API Server',
        },
      ],
      components: {
        securitySchemes: {
          ApiKey: {
            type: 'apiKey',
            name: 'x-api-key',
            in: 'header',
          },
        },
      },
      // Swagger UI sends an authorized key only on operations whose security names its scheme.
      security: [{ ApiKey: [] }],
    },
    {
      setOperationId: true,
      operationMapper: (operation, appRoute) => {
        // Fail closed: missing visibility metadata is treated as 'internal' so a forgotten tag never leaks an endpoint into the public doc.
        if (!visibilityFilter.includes(routeVisibility(appRoute.metadata))) {
          return { ...operation, 'x-internal': true };
        }
        const security = anonymous.has(openApiOperationKey(appRoute.method, appRoute.path)) ? { security: [] } : {};
        return {
          ...operation,
          tags: [deriveTagFromPath(appRoute.path)],
          ...security,
        };
      },
    },
  );

  const usedTags = new Set<string>();
  if (doc.paths) {
    for (const [pathKey, pathItem] of Object.entries(doc.paths)) {
      if (!pathItem) continue;
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const op = pathItem[method] as Record<string, unknown> | undefined;
        if (op?.['x-internal']) {
          delete pathItem[method];
        } else if (op?.tags) {
          for (const tag of op.tags as string[]) {
            usedTags.add(tag);
          }
        }
      }
      const remaining = ['get', 'post', 'put', 'patch', 'delete'].filter((m) => pathItem[m as keyof typeof pathItem]);
      if (remaining.length === 0) {
        delete doc.paths[pathKey];
      }
    }
  }

  doc.tags = [...usedTags].sort().map((name) => ({ name }));

  if (prisma) {
    const layers = await prisma.layer.findMany({
      where: { kind: 'BASE' },
      select: { slug: true },
      orderBy: { slug: 'asc' },
    });
    injectOsSlugEnum(
      doc,
      layers.map((l) => l.slug),
    );
  }

  return doc;
}

export function injectOsSlugEnum(node: unknown, slugs: string[]): void {
  if (Array.isArray(node)) {
    for (const element of node) {
      injectOsSlugEnum(element, slugs);
    }
    return;
  }
  if (!isRecord(node)) return;
  if (node.pattern === OPERATING_SYSTEM_SLUG_PATTERN.source && node.type === 'string' && slugs.length > 0) {
    node.enum = slugs;
  }
  for (const value of Object.values(node)) {
    injectOsSlugEnum(value, slugs);
  }
}
