import { z } from 'zod';
import { paginationQuerySchema } from '../../common/http/paginated.js';
import { Role, UserStatus } from '../../generated/prisma/enums.js';

export const uuidParam = z.uuid();

export const listUsersQuerySchema = paginationQuerySchema.extend({
  role: z.enum(Role).optional(),
  status: z.enum(UserStatus).optional(),
  /** Name, email or Telegram username contains this text. */
  search: z.string().trim().min(1).max(100).optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const updateUserSchema = z
  .strictObject({
    role: z.enum(Role).optional(),
    status: z.enum(UserStatus).optional(),
    name: z.string().trim().min(1).max(100).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Send at least one field to change');
export type UpdateUser = z.infer<typeof updateUserSchema>;

const telegramUsername = z
  .string()
  .trim()
  .transform((value) => value.replace(/^@/, '').toLowerCase())
  .pipe(z.string().regex(/^[a-z0-9_]{5,32}$/, 'not a valid Telegram username'));

export const createInviteSchema = z
  .strictObject({
    email: z
      .email()
      .transform((value) => value.toLowerCase())
      .optional(),
    telegramUsername: telegramUsername.optional(),
    role: z.enum([Role.STAFF, Role.ADMIN]).default(Role.STAFF),
  })
  .refine(
    (value) => Boolean(value.email) !== Boolean(value.telegramUsername),
    'Give either an email or a Telegram username',
  );
export type CreateInvite = z.infer<typeof createInviteSchema>;
