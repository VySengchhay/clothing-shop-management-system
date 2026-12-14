-- Sizes the way shops in Cambodia write them: XXL → 2XL, XXXL → 3XL, …
-- Only the size label changes; SKUs (maybe printed on labels already) keep their value.
-- A product that somehow already has both XXL and 2XL in one colour is left as it is.

WITH renames(old_size, new_size) AS (
  VALUES ('XXL', '2XL'), ('XXXL', '3XL'), ('XXXXL', '4XL'), ('XXXXXL', '5XL')
)
UPDATE "product_variants" AS v
   SET "size" = r.new_size,
       "updated_at" = now()
  FROM renames r
 WHERE upper(v."size") = r.old_size
   AND NOT EXISTS (
         SELECT 1 FROM "product_variants" o
          WHERE o."product_id" = v."product_id"
            AND o."color" = v."color"
            AND upper(o."size") = r.new_size
       );

-- Orders keep what was sold, written the same way, so reports and receipts match the shop.
WITH renames(old_size, new_size) AS (
  VALUES ('XXL', '2XL'), ('XXXL', '3XL'), ('XXXXL', '4XL'), ('XXXXXL', '5XL')
)
UPDATE "order_items" AS i
   SET "size" = r.new_size
  FROM renames r
 WHERE upper(i."size") = r.old_size;
