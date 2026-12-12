import { z } from 'zod';

/**
 * A date filter from the query string: "2026-12-01" or "2026-12-01T09:30:00+07:00".
 * Declared as a string (then converted) so Swagger can describe it — z.coerce.date() cannot be.
 */
export const dateParam = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform((value) => new Date(value));
