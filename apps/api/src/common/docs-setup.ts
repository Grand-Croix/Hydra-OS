import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { PrismaClient } from 'src/prisma/prisma.client';
import { BRAND_NAME } from './branding';
import { getRedocHtml, swaggerCss } from './docs-html';
import { API_DOCS_PATHS } from './docs-paths';
import { generateApiDocument } from './openapi';

export async function registerApiDocs(app: INestApplication): Promise<void> {
  const prisma = app.get(PrismaClient);
  const v1Doc = await generateApiDocument(prisma, ['public']);

  SwaggerModule.setup(API_DOCS_PATHS.swaggerV1, app, () => v1Doc, {
    customCss: swaggerCss,
    customSiteTitle: `${BRAND_NAME} API v1`,
    swaggerOptions: {
      tagsSorter: 'alpha',
      operationsSorter: 'alpha',
      persistAuthorization: false,
    },
  });

  SwaggerModule.setup(API_DOCS_PATHS.swagger, app, () => v1Doc, {
    customCss: swaggerCss,
    customSiteTitle: `${BRAND_NAME} API Documentation`,
    swaggerOptions: {
      tagsSorter: 'alpha',
      operationsSorter: 'alpha',
      persistAuthorization: false,
    },
  });

  const httpAdapter = app.getHttpAdapter();
  const send = (res: { type: (t: string) => void; send: (b: string) => void }, body: string) => {
    res.type('text/html');
    res.send(body);
  };

  const specUrl = `${API_DOCS_PATHS.swaggerV1}-json`;
  httpAdapter.get(API_DOCS_PATHS.redocV1, (_req: unknown, res) => send(res, getRedocHtml(specUrl)));
  httpAdapter.get(API_DOCS_PATHS.redoc, (_req: unknown, res) => send(res, getRedocHtml(specUrl)));
}
