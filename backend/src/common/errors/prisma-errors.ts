import { HttpStatus } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';

export interface MappedPrismaError {
  status: HttpStatus;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

interface AdapterCause {
  originalCode?: string;
  constraint?: { index?: string; fields?: string[] };
  table?: string;
}

function causeOf(error: Prisma.PrismaClientKnownRequestError): AdapterCause | undefined {
  const meta = error.meta as { driverAdapterError?: { cause?: AdapterCause } } | undefined;
  return meta?.driverAdapterError?.cause;
}

/** "products_slug_key" on table "products" → "slug"; "product_variants_product_id_size_color_key" → "product_id_size_color". */
function fieldFromConstraint(
  index: string | undefined,
  table: string | undefined,
): string | undefined {
  if (!index) return undefined;
  let name = index.replace(/_(key|fkey|pkey)$/, '');
  if (table && name.startsWith(`${table}_`)) name = name.slice(table.length + 1);
  return name;
}

/**
 * Database errors a client can cause (duplicate value, missing row, row still in use,
 * business-rule CHECK) become 4xx answers instead of 500s. Anything else returns null.
 */
export function mapPrismaError(error: unknown): MappedPrismaError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  const cause = causeOf(error);

  switch (error.code) {
    case 'P2002': {
      const field = fieldFromConstraint(cause?.constraint?.index, cause?.table);
      return {
        status: HttpStatus.CONFLICT,
        code: 'DUPLICATE',
        message: field
          ? `This ${field.replaceAll('_', ' ')} is already used.`
          : 'This value is already used.',
        details: field ? { field } : undefined,
      };
    }
    case 'P2025':
      return { status: HttpStatus.NOT_FOUND, code: 'NOT_FOUND', message: 'Not found.' };
    case 'P2003':
      return {
        status: HttpStatus.CONFLICT,
        code: 'REFERENCE_ERROR',
        message: 'A related record is missing, or this record is still in use.',
        details: { constraint: cause?.constraint?.index },
      };
  }

  if (cause?.originalCode === '23514') {
    return {
      status: HttpStatus.BAD_REQUEST,
      code: 'RULE_VIOLATION',
      message:
        'The data breaks a shop rule (e.g. price must be above 0, stock cannot be negative).',
      details: { constraint: cause.constraint?.index },
    };
  }
  return null;
}
