import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '../../generated/prisma/enums.js';
import type { AuthUser } from './auth-user.js';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES = 'auth:roles';

/** Every route needs a signed-in user unless it is marked @Public(). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/**
 * Restrict a route (or a whole controller) to some roles:
 *   @Roles(Role.ADMIN)              admin only
 *   @Roles(Role.ADMIN, Role.STAFF)  shop staff
 * No @Roles = any signed-in user.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** The signed-in user: `@CurrentUser() user: AuthUser` or `@CurrentUser('id') userId: string`. */
export const CurrentUser = createParamDecorator(
  (field: keyof AuthUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<Request>().user;
    return field ? user?.[field] : user;
  },
);
