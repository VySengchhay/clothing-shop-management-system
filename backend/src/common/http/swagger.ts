import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

const DESCRIPTION = `
Online store, POS and admin API for the clothing shop. Full rules: \`docs/API_CONVENTIONS.md\`.

**Sign in (for trying the API here)**
1. Open \`/api/v1/auth/google\` in this browser and sign in.
2. Call \`POST /api/v1/auth/refresh\` below (the refresh cookie is sent automatically) and copy \`accessToken\`.
3. Click **Authorize** and paste it. It lasts 15 minutes; refresh again for a new one.

**Responses** — success: \`{ "data": … }\`, lists: \`{ "data": [...], "meta": { page, limit, total, totalPages } }\`.
Errors: \`{ "error": { "code", "message", "details" }, "requestId" }\` — show \`message\` to people, branch on \`code\`.

**Money** is a string with 2 decimals in USD (\`"12.50"\`). **Dates** are ISO 8601 in UTC; report days are shop days (Asia/Phnom_Penh).

**Rate limits** — headers \`RateLimit-Limit\`, \`RateLimit-Remaining\`, \`RateLimit-Reset\`. Over the limit: 429 \`RATE_LIMITED\` with \`Retry-After\` (seconds).
`;

const TAGS: [string, string][] = [
  ['auth', 'Google and Telegram sign-in, token refresh, sign-out'],
  ['store', 'Public shop: categories and products (no sign-in needed)'],
  ['me', 'The signed-in shopper: profile, cart, checkout, orders, Bakong payment, receipts'],
  ['admin: POS', 'Counter sales paid in cash'],
  ['admin: orders', 'All orders, pickup at the shop, issues, receipts, order history'],
  ['admin: catalog', 'Categories, products, sizes/colors, photos'],
  ['admin: inventory', 'Stock received, corrections, history, low stock'],
  ['admin: customers', 'Walk-in and online customers'],
  ['admin: reports', 'Sales, best sellers, stock value'],
  ['admin: users', 'Staff accounts and invites (ADMIN)'],
  ['admin: audit', 'Who changed what (ADMIN)'],
  ['health', 'Load balancer probes (outside /api/v1)'],
];

type SchemaObject = NonNullable<NonNullable<OpenAPIObject['components']>['schemas']>[string];

const ERROR_SCHEMA: SchemaObject = {
  type: 'object',
  required: ['error', 'requestId'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string', example: 'INSUFFICIENT_STOCK' },
        message: { type: 'string', example: 'Only 2 left of “Linen Shirt – M / White”.' },
        details: { type: 'object', additionalProperties: true, nullable: true },
      },
    },
    requestId: { type: 'string', example: '1f0c6c2e-8f3a-4c41-9a39-2b7f9e7d1a10' },
  },
};

const errorResponse = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
});

/** The OpenAPI document served at /docs and /docs/json. */
export function buildSwaggerDocument(app: INestApplication): OpenAPIObject {
  const builder = new DocumentBuilder()
    .setTitle('Clothing Shop API')
    .setDescription(DESCRIPTION)
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });
  for (const [name, description] of TAGS) builder.addTag(name, description);

  const document = SwaggerModule.createDocument(app, builder.build());
  document.components ??= {};
  document.components.schemas = { ...document.components.schemas, ErrorResponse: ERROR_SCHEMA };

  // Every operation can fail the same way: describe the error shape once, everywhere.
  for (const methods of Object.values(document.paths)) {
    for (const operation of Object.values(methods)) {
      if (!operation || typeof operation !== 'object' || !('responses' in operation)) continue;
      const responses = operation.responses as Record<string, unknown>;
      if (operation.security?.length) {
        responses['401'] ??= errorResponse('Not signed in, or the access token expired');
        responses['403'] ??= errorResponse('Signed in, but this role may not do it');
      }
      responses['429'] ??= errorResponse('Too many requests — wait Retry-After seconds');
      responses['default'] ??= errorResponse(
        'Any other error (400 validation, 404 not found, 409 business rule) — see error.code',
      );
    }
  }
  return document;
}

export const SWAGGER_UI_OPTIONS = {
  jsonDocumentUrl: 'docs/json',
  customSiteTitle: 'Clothing Shop API',
  swaggerOptions: {
    persistAuthorization: true,
    withCredentials: true, // send the refresh cookie from "Try it out"
    displayRequestDuration: true,
    tagsSorter: 'alpha',
    operationsSorter: 'method',
    docExpansion: 'none',
    filter: true,
  },
};
