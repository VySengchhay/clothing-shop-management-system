import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ROLES } from '../../../common/auth/auth.decorators.js';
import { AppError } from '../../../common/errors/app-error.js';
import type { Role } from '../../../generated/prisma/enums.js';

/** Runs after AuthGuard. Signed in but not allowed → 403. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;

    const user = context.switchToHttp().getRequest<Request>().user;
    if (!user) {
      throw new AppError('UNAUTHORIZED', 'Please sign in.', HttpStatus.UNAUTHORIZED);
    }
    if (!roles.includes(user.role)) {
      throw new AppError(
        'FORBIDDEN',
        'You do not have permission to do this.',
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}
