-- Disposable unique-constraint model for catalog race conditions.
-- This is NOT a production schema or RPC.
\\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS cm_constraints CASCADE;
CREATE SCHEMA cm_constraints;
CREATE TABLE cm_constraints.products (
  id text PRIMARY KEY,
  product_code text NOT NULL UNIQUE
);
CREATE TABLE cm_constraints.suppliers (
  id text PRIMARY KEY
);
CREATE TABLE cm_constraints.supplier_products (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id text NOT NULL REFERENCES cm_constraints.suppliers(id),
  product_id text NOT NULL REFERENCES cm_constraints.products(id),
  supplier_sku text NOT NULL,
  preferred boolean NOT NULL DEFAULT false,
  UNIQUE (supplier_id, product_id)
);
CREATE UNIQUE INDEX one_supplier_sku
  ON cm_constraints.supplier_products(supplier_id, supplier_sku)
  WHERE supplier_sku <> '';
CREATE UNIQUE INDEX one_preferred_mapping_per_product
  ON cm_constraints.supplier_products(product_id)
  WHERE preferred;
INSERT INTO cm_constraints.suppliers(id) VALUES ('supplier-a'),('supplier-b');
INSERT INTO cm_constraints.products(id,product_code) VALUES
 ('seed-product','SEED-CODE'),
 ('preferred-target','PREFERRED-TARGET');
SELECT 'PASS: disposable catalog uniqueness fixture ready' AS result;
