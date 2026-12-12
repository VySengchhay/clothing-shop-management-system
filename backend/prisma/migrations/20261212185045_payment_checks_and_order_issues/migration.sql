-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "issue" VARCHAR(40);

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "last_checked_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "orders_issue_idx" ON "orders"("issue");

-- One open Bakong QR per order (added by hand): two tabs opening the payment page at the same
-- moment get the same QR instead of two different ones.
CREATE UNIQUE INDEX "payments_one_pending_bakong_per_order"
  ON "payments" ("order_id")
  WHERE "provider" = 'BAKONG' AND "status" = 'PENDING';
