-- Disposable lock-order fixture: reproduce the checkout/launch inversion, then prove a common order.
-- This schema is synthetic and never touches production tables or functions.
DROP SCHEMA IF EXISTS hc_lock_order_test CASCADE;
CREATE SCHEMA hc_lock_order_test;
CREATE TABLE hc_lock_order_test.supplier_config(id integer PRIMARY KEY, enabled boolean NOT NULL);
CREATE TABLE hc_lock_order_test.products(id integer PRIMARY KEY, active boolean NOT NULL);
INSERT INTO hc_lock_order_test.supplier_config VALUES (1,true);
INSERT INTO hc_lock_order_test.products VALUES (1,true);
