-- Preserve storefront read/write access while removing overlapping permissive
-- SELECT policies. Admin reads remain unrestricted; public reads remain limited
-- to active categories and visible placements in active categories.
DROP POLICY IF EXISTS storefront_categories_admin_all ON public.storefront_categories;
DROP POLICY IF EXISTS storefront_categories_public_read ON public.storefront_categories;

CREATE POLICY storefront_categories_public_read
ON public.storefront_categories
FOR SELECT TO anon, authenticated
USING (
  is_active = true
  OR EXISTS (
    SELECT 1 FROM public.admin_users a
    WHERE a.user_id = (SELECT auth.uid())
  )
);

CREATE POLICY storefront_categories_admin_insert
ON public.storefront_categories
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);

CREATE POLICY storefront_categories_admin_update
ON public.storefront_categories
FOR UPDATE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);

CREATE POLICY storefront_categories_admin_delete
ON public.storefront_categories
FOR DELETE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);

DROP POLICY IF EXISTS product_storefront_placements_admin_all ON public.product_storefront_placements;
DROP POLICY IF EXISTS product_storefront_placements_public_read ON public.product_storefront_placements;

CREATE POLICY product_storefront_placements_public_read
ON public.product_storefront_placements
FOR SELECT TO anon, authenticated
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

CREATE POLICY product_storefront_placements_admin_insert
ON public.product_storefront_placements
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);

CREATE POLICY product_storefront_placements_admin_update
ON public.product_storefront_placements
FOR UPDATE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
)
WITH CHECK (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);

CREATE POLICY product_storefront_placements_admin_delete
ON public.product_storefront_placements
FOR DELETE TO authenticated
USING (
  EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()))
);
