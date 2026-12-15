/**
 * Deletes the demo products of a category that have no real photo (only the drawn demo
 * pictures, or no picture at all). Lists them first; deletes only with --yes.
 *
 *   npm run db:remove-drawn-products -- men-t-shirts          list what would be deleted
 *   npm run db:remove-drawn-products -- men-t-shirts --yes    delete them
 *
 * A photo is real when it was uploaded in the staff area (recorded in the activity log as
 * product_image.upload) or came with db:import-photos. Deleting works like Delete product in
 * the staff area: hidden from the store and staff lists, kept in past orders and reports.
 */
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { createSeedClient } from './client.js';

async function main(categorySlug: string, apply: boolean): Promise<void> {
  const prisma = createSeedClient();
  try {
    const category = await prisma.category.findUnique({
      where: { slug: categorySlug },
      select: { id: true, name: true, children: { select: { id: true } } },
    });
    if (!category) throw new Error(`Category "${categorySlug}" does not exist.`);

    const products = await prisma.product.findMany({
      where: {
        deletedAt: null,
        categoryId: { in: [category.id, ...category.children.map((c) => c.id)] },
      },
      select: {
        id: true,
        name: true,
        slug: true,
        images: { select: { id: true } },
        variants: { select: { _count: { select: { orderItems: true } } } },
      },
      orderBy: { name: 'asc' },
    });

    // Photos uploaded in the staff area.
    const uploads = await prisma.auditLog.findMany({
      where: { action: 'product_image.upload', entityId: { in: products.map((p) => p.id) } },
      select: { after: true },
    });
    const uploaded = new Set(
      uploads.flatMap((u) =>
        ((u.after as { imageIds?: string[] } | null)?.imageIds ?? []).map(String),
      ),
    );
    // Products added by db:import-photos (their opening stock says so).
    const imported = new Set(
      (
        await prisma.productVariant.findMany({
          where: {
            productId: { in: products.map((p) => p.id) },
            stockMovements: { some: { reason: 'Opening stock (photo import)' } },
          },
          select: { productId: true },
          distinct: ['productId'],
        })
      ).map((v) => v.productId),
    );

    const keep = products.filter(
      (p) => imported.has(p.id) || p.images.some((image) => uploaded.has(image.id)),
    );
    const remove = products.filter((p) => !keep.includes(p));

    console.log(`${category.name}: ${products.length} products`);
    console.log(`\nKept, they have real photos (${keep.length}):`);
    for (const p of keep) console.log(`  = ${p.name}`);
    console.log(
      `\n${apply ? 'Deleted' : 'Would delete'}, only drawn pictures or none (${remove.length}):`,
    );
    for (const p of remove) {
      const sold = p.variants.reduce((n, v) => n + v._count.orderItems, 0);
      console.log(
        `  x ${p.name}  (${p.images.length} drawn pictures${sold ? `, in ${sold} past order lines, which stay` : ''})`,
      );
    }

    if (!apply) {
      console.log(
        remove.length
          ? `\nNothing deleted yet. To delete these ${remove.length}, run the same command with --yes at the end.`
          : '\nNothing to delete.',
      );
      return;
    }

    for (const p of remove) {
      await prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id: p.id },
          data: {
            deletedAt: new Date(),
            isActive: false,
            slug: `${p.slug.slice(0, 80)}-deleted-${randomUUID().slice(0, 8)}`,
          },
        });
        await tx.productVariant.updateMany({
          where: { productId: p.id },
          data: { isActive: false },
        });
        await tx.cartItem.deleteMany({ where: { variant: { productId: p.id } } });
        await tx.auditLog.create({
          data: {
            action: 'product.delete',
            entity: 'product',
            entityId: p.id,
            before: { name: p.name, slug: p.slug, reason: 'demo product without real photos' },
          },
        });
      });
    }
    console.log(`\nDone: ${remove.length} products deleted.`);
  } finally {
    await prisma.$disconnect();
  }

  if (apply && process.env.REDIS_URL) {
    const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
    await redis.incr('cache:catalog:version').catch(() => undefined);
    redis.disconnect();
  }
}

const [category, flag] = process.argv.slice(2);
if (!category) {
  console.error('Give the category: npm run db:remove-drawn-products -- men-t-shirts');
  process.exit(1);
}
main(category, flag === '--yes').catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
