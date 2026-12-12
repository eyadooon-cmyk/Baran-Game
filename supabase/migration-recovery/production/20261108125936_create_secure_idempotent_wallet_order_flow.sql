ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_currency text,
  ADD COLUMN IF NOT EXISTS client_request_id uuid;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_currency_check
  CHECK (payment_currency IS NULL OR payment_currency IN ('USD','SYP'));

CREATE UNIQUE INDEX IF NOT EXISTS orders_user_client_request_unique
  ON public.orders(user_id, client_request_id)
  WHERE client_request_id IS NOT NULL;

ALTER TABLE public.wallet_transactions
  ADD COLUMN IF NOT EXISTS order_id uuid
  REFERENCES public.orders(id) ON DELETE SET NULL;

CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_one_order_payment
  ON public.wallet_transactions(order_id)
  WHERE order_id IS NOT NULL AND transaction_type='order_payment';

CREATE OR REPLACE FUNCTION public.baran_create_wallet_order(
  p_product_code text,
  p_quantity integer,
  p_player_id text,
  p_payment_currency text,
  p_request_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_balance numeric;
  v_amount numeric;
  v_player_id text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_product_category text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول أولاً.' USING errcode='28000';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'معرّف الطلب غير صالح.' USING errcode='22023';
  END IF;

  IF p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9][A-Z0-9_-]{1,59}$' THEN
    RAISE EXCEPTION 'رمز المنتج غير صالح.' USING errcode='22023';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100 THEN
    RAISE EXCEPTION 'الكمية يجب أن تكون بين 1 و100.' USING errcode='22023';
  END IF;

  IF p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP') THEN
    RAISE EXCEPTION 'عملة الدفع غير مدعومة.' USING errcode='22023';
  END IF;

  IF v_player_id IS NOT NULL AND char_length(v_player_id) > 100 THEN
    RAISE EXCEPTION 'معرّف اللاعب طويل جداً.' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_request_id::text,0));

  SELECT * INTO v_existing
  FROM public.orders
  WHERE user_id=v_user_id AND client_request_id=p_request_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.product_code<>p_product_code
       OR v_existing.quantity<>p_quantity
       OR coalesce(v_existing.player_id,'')<>coalesce(v_player_id,'')
       OR v_existing.payment_currency<>p_payment_currency THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    RETURN jsonb_build_object(
      'success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_currency',v_existing.payment_currency,
      'total_usd',v_existing.total_price_usd,'total_syp',v_existing.total_price_syp
    );
  END IF;

  SELECT category INTO v_product_category
  FROM public.products
  WHERE product_code=p_product_code AND is_active=true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير متاح حالياً.' USING errcode='P0002';
  END IF;

  IF v_product_category='game' AND (v_player_id IS NULL OR char_length(v_player_id)<3) THEN
    RAISE EXCEPTION 'أدخل معرّف اللاعب بشكل صحيح.' USING errcode='22023';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(v_user_id,0,0)
  ON CONFLICT(user_id) DO NOTHING;

  SELECT * INTO v_order
  FROM public.orders
  WHERE false;

  INSERT INTO public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  VALUES(v_user_id,p_product_code,v_player_id,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount := CASE WHEN p_payment_currency='USD'
    THEN v_order.total_price_usd ELSE v_order.total_price_syp END;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'تعذر احتساب سعر الطلب.' USING errcode='22023';
  END IF;

  SELECT CASE WHEN p_payment_currency='USD' THEN balance_usd ELSE balance_syp END
  INTO v_balance
  FROM public.wallets
  WHERE user_id=v_user_id
  FOR UPDATE;

  IF v_balance IS NULL OR v_balance < v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب.';
  END IF;

  IF p_payment_currency='USD' THEN
    UPDATE public.wallets SET balance_usd=balance_usd-v_amount WHERE user_id=v_user_id;
  ELSE
    UPDATE public.wallets SET balance_syp=balance_syp-v_amount WHERE user_id=v_user_id;
  END IF;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(v_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب Baran Game #'||left(v_order.id::text,8),v_order.id);

  INSERT INTO public.order_fulfillment(order_id,supplier_status)
  VALUES(v_order.id,'not_sent')
  ON CONFLICT(order_id) DO NOTHING;

  RETURN jsonb_build_object(
    'success',true,'duplicate',false,'order_id',v_order.id,
    'status',v_order.status,'payment_currency',p_payment_currency,
    'amount_charged',v_amount,'total_usd',v_order.total_price_usd,
    'total_syp',v_order.total_price_syp
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.baran_create_wallet_order(text,integer,text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.baran_create_wallet_order(text,integer,text,text,uuid) TO authenticated, service_role;