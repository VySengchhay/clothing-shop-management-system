import { createPgAdapter } from '../src/infra/prisma/pg-adapter.js';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';

/**
 * The CHECK constraints from the init migration (business rules 01–04 of the system analysis).
 * Every test runs inside a transaction that is rolled back, so the database is left unchanged.
 */
describe('Database business rules (e2e)', () => {
  const prisma = new PrismaClient({
    adapter: createPgAdapter(process.env.DATABASE_URL!),
  });
  const rollback = new Error('rollback');

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function inRolledBackTx(fn: (tx: Prisma.TransactionClient) => Promise<void>) {
    await expect(
      prisma.$transaction(async (tx) => {
        await fn(tx);
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  }

  async function makeVariant(tx: Prisma.TransactionClient, stock: number) {
    const category = await tx.category.create({
      data: { name: 'Test', slug: `test-${crypto.randomUUID()}` },
    });
    const product = await tx.product.create({
      data: {
        name: 'Test tee',
        slug: `test-tee-${crypto.randomUUID()}`,
        categoryId: category.id,
        basePrice: new Prisma.Decimal('10.00'),
      },
    });
    return tx.productVariant.create({
      data: {
        productId: product.id,
        sku: `TEST-${crypto.randomUUID().slice(0, 8)}`,
        size: 'M',
        color: 'Black',
        stockQuantity: stock,
      },
    });
  }

  it("times written by Prisma agree with the database's now(), whatever the server time zone", async () => {
    await inRolledBackTx(async (tx) => {
      const category = await tx.category.create({
        data: { name: 'tz', slug: `tz-${crypto.randomUUID()}` },
      });
      const [row] = await tx.$queryRaw<{ diff: number }[]>`
        SELECT abs(extract(epoch FROM (created_at - now())))::int AS diff
          FROM categories WHERE id = ${category.id}::uuid`;
      expect(row!.diff).toBeLessThan(5);
    });
  });

  it('rejects a product price of 0 or less (rule 01, TC09)', async () => {
    await inRolledBackTx(async (tx) => {
      const category = await tx.category.create({
        data: { name: 'Test', slug: `test-${crypto.randomUUID()}` },
      });
      await expect(
        tx.$executeRaw`INSERT INTO products (id, name, slug, category_id, base_price, updated_at)
          VALUES (gen_random_uuid(), 'Bad', ${`bad-${crypto.randomUUID()}`}, ${category.id}::uuid, -5, now())`,
      ).rejects.toThrow(/products_base_price_positive/);
    });
  });

  it('never lets stock go below zero (rule 03, TC06)', async () => {
    await inRolledBackTx(async (tx) => {
      const variant = await makeVariant(tx, 3);
      await expect(
        tx.$executeRaw`UPDATE product_variants SET stock_quantity = stock_quantity - 5 WHERE id = ${variant.id}::uuid`,
      ).rejects.toThrow(/product_variants_stock_non_negative/);
    });
  });

  it('a conditional decrement sells only what is in stock (TC10: 10 - 2 = 8)', async () => {
    await inRolledBackTx(async (tx) => {
      const variant = await makeVariant(tx, 10);
      const sold = await tx.productVariant.updateMany({
        where: { id: variant.id, stockQuantity: { gte: 2 } },
        data: { stockQuantity: { decrement: 2 } },
      });
      expect(sold.count).toBe(1);

      const tooMany = await tx.productVariant.updateMany({
        where: { id: variant.id, stockQuantity: { gte: 50 } },
        data: { stockQuantity: { decrement: 50 } },
      });
      expect(tooMany.count).toBe(0);

      const after = await tx.productVariant.findUniqueOrThrow({ where: { id: variant.id } });
      expect(after.stockQuantity).toBe(8);
    });
  });

  it('requires line total = quantity × unit price (rule 04, TC05)', async () => {
    await inRolledBackTx(async (tx) => {
      const variant = await makeVariant(tx, 10);
      const order = await tx.order.create({
        data: {
          orderNo: `TEST-${crypto.randomUUID().slice(0, 8)}`,
          channel: 'POS',
          subtotal: new Prisma.Decimal('20.00'),
          total: new Prisma.Decimal('20.00'),
        },
      });
      const item = {
        orderId: order.id,
        variantId: variant.id,
        productName: 'Test tee',
        sku: variant.sku,
        size: 'M',
        color: 'Black',
        quantity: 2,
        unitPrice: new Prisma.Decimal('10.00'),
      };

      await tx.orderItem.create({ data: { ...item, lineTotal: new Prisma.Decimal('20.00') } });
      await expect(
        tx.orderItem.create({ data: { ...item, lineTotal: new Prisma.Decimal('25.00') } }),
      ).rejects.toThrow(/order_items_line_total_matches/);
    });
  });
});
