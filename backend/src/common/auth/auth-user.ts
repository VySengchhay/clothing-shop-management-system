import type { Role } from '../../generated/prisma/enums.js';

/** The signed-in user attached to every authenticated request (loaded from the database each time). */
export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  role: Role;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}
