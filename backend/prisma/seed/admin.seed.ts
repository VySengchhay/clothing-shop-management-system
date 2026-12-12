import { Role, UserStatus, type PrismaClient } from '../../src/generated/prisma/client.js';

/**
 * Creates (or promotes) the first admin from SUPER_ADMIN_EMAIL.
 * There are no passwords: the admin signs in with the Google account that owns this email.
 */
export async function seedAdmin(prisma: PrismaClient): Promise<void> {
  const email = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email) {
    console.warn('  ! SUPER_ADMIN_EMAIL is not set — skipping admin');
    return;
  }
  const name = process.env.SUPER_ADMIN_NAME?.trim() || 'Shop Admin';

  const admin = await prisma.user.upsert({
    where: { email },
    update: { role: Role.ADMIN, status: UserStatus.ACTIVE },
    create: { email, name, role: Role.ADMIN },
  });
  console.log(`  ✓ admin ${admin.email}`);
}
