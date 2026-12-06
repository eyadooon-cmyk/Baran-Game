-- Keep public storefront reads independent from the private admin_users table.
-- The previous combined anon/authenticated policies evaluated admin_users for anon,
-- causing permission-denied 503 responses on the public category endpoint.
DROP POLICY IF EXISTS storefront_categories_public_read ON public.storefront_categories;
DROP POLICY IF EXISTS storefront_categories_authenticated_read ON public.storefront_categories;

CREATE POLICY storefront_categories_public_read
ON public.storefront_categories
FOR SELECT TO anon
USING (is_active = true);

CREATE POLICY storefront_categories_authenticated_read
ON public.storefront_categories
FOR SELECT TO authenticated
USING (
  is_active = true
  OR EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS product_storefront_placements_public_read ON public.product_storefront_placements;
DROP POLICY IF EXISTS product_storefront_placements_authenticated_read ON public.product_storefront_placements;

CREATE POLICY product_storefront_placements_public_read
ON public.product_storefront_placements
FOR SELECT TO anon
USING (
  is_visible = true
  AND EXISTS (
    SELECT 1 FROM public.storefront_categories c
    WHERE c.id = product_storefront_placements.category_id
      AND c.is_active = true
  )
);

CREATE POLICY product_storefront_placements_authenticated_read
ON public.product_storefront_placements
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = (SELECT auth.uid())
  )
  OR (
    is_visible = true
    AND EXISTS (
      SELECT 1 FROM public.storefront_categories c
      WHERE c.id = product_storefront_placements.category_id
        AND c.is_active = true
    )
  )
);
