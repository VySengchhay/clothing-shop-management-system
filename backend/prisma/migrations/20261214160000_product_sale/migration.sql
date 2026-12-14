-- Sale prices: percent off a product (every size and colour), optionally between two times.
ALTER TABLE "products" ADD COLUMN "discount_percent" SMALLINT,
ADD COLUMN "discount_starts_at" TIMESTAMPTZ(3),
ADD COLUMN "discount_ends_at" TIMESTAMPTZ(3),
ADD COLUMN "is_featured" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "products"
  ADD CONSTRAINT "products_discount_percent_range" CHECK ("discount_percent" IS NULL OR "discount_percent" BETWEEN 1 AND 90),
  ADD CONSTRAINT "products_discount_dates_order" CHECK (
    "discount_starts_at" IS NULL OR "discount_ends_at" IS NULL OR "discount_ends_at" > "discount_starts_at"
  );

CREATE INDEX "products_is_featured_idx" ON "products"("is_featured");

-- What an item cost before the sale, kept on the order line ("You saved $5.00").
ALTER TABLE "order_items" ADD COLUMN "list_price" DECIMAL(12,2);
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_list_price_not_below" CHECK ("list_price" IS NULL OR "list_price" >= "unit_price");
