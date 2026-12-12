import { PrismaPg } from '@prisma/adapter-pg';

/**
 * The PostgreSQL driver adapter for Prisma, with every connection's session time zone set to UTC.
 *
 * Prisma sends and reads timestamps without an offset. If the database server runs in another
 * time zone (a server in Asia/Phnom_Penh, some managed databases), times written by Prisma and
 * SQL's now() would disagree by hours — holds would look expired, `updated_at` would be wrong.
 * Forcing UTC per connection makes both agree whatever the server's own setting is.
 */
export function createPgAdapter(connectionString: string): PrismaPg {
  return new PrismaPg({ connectionString, options: '-c TimeZone=UTC' });
}
