-- 1. Sequence for WhatsApp order numbers (starts at 105 after sample orders #103 and #104)
CREATE SEQUENCE IF NOT EXISTS public.whatsapp_order_num_seq START 105;

-- 2. Core Tables
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Despensa',
  cost_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  sell_price NUMERIC(10,2) NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 5,
  unit TEXT NOT NULL DEFAULT 'pza',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  balance NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  credit_limit NUMERIC(10,2) NOT NULL DEFAULT 1000,
  note TEXT DEFAULT '',
  last_activity TEXT NOT NULL DEFAULT 'Sin movimientos',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.whatsapp_orders (
  id TEXT PRIMARY KEY,
  order_number INTEGER NOT NULL DEFAULT nextval('public.whatsapp_order_num_seq'),
  customer_name TEXT NOT NULL,
  customer_phone TEXT DEFAULT '',
  delivery_info TEXT NOT NULL DEFAULT 'Pasa a recoger',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total NUMERIC(10,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'nuevo' CHECK (status IN ('nuevo', 'listo', 'entregado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('venta', 'gasto', 'surtido', 'abono', 'fiado')),
  description TEXT NOT NULL,
  amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  cost_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  payment_method TEXT DEFAULT 'efectivo',
  customer_id TEXT REFERENCES public.customers(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.daily_stock_checks (
  id TEXT PRIMARY KEY,
  check_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT DEFAULT '',
  discrepancies JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.processed_mutations (
  mutation_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Enable Row Level Security (RLS)
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_stock_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_mutations ENABLE ROW LEVEL SECURITY;

-- Quick-start policies for development (allows anon/authenticated reads & writes).
-- BEFORE PRODUCTION: replace `TO anon, authenticated` with `TO authenticated` and add Supabase Auth login.
CREATE POLICY "dev_all_products" ON public.products FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "dev_all_customers" ON public.customers FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "dev_all_orders" ON public.whatsapp_orders FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "dev_all_transactions" ON public.transactions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "dev_all_checks" ON public.daily_stock_checks FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "dev_all_mutations" ON public.processed_mutations FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

-- 4. Enable Realtime so new WhatsApp orders and sales appear live on the tablet
ALTER PUBLICATION supabase_realtime ADD TABLE public.whatsapp_orders;
ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
ALTER PUBLICATION supabase_realtime ADD TABLE public.customers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.transactions;

-- 5. Idempotent Offline Sync RPC Function
CREATE OR REPLACE FUNCTION public.sync_mutations(mutations JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  mut JSONB;
  p JSONB;
  item JSONB;
  mut_id TEXT;
  mut_type TEXT;
  ts TIMESTAMPTZ;
  applied_ids TEXT[] := '{}';
  ord_rec RECORD;
BEGIN
  FOR mut IN SELECT * FROM jsonb_array_elements(COALESCE(mutations, '[]'::jsonb))
  LOOP
    mut_id := mut->>'id';
    mut_type := mut->>'type';
    p := COALESCE(mut->'payload', '{}'::jsonb);
    ts := COALESCE((mut->>'timestamp')::timestamptz, now());

    IF mut_id IS NULL THEN
      CONTINUE;
    END IF;

    -- Skip if already processed (idempotency guard for flaky connections)
    IF EXISTS (SELECT 1 FROM public.processed_mutations WHERE mutation_id = mut_id) THEN
      applied_ids := array_append(applied_ids, mut_id);
      CONTINUE;
    END IF;

    IF mut_type = 'ADJUST_STOCK' THEN
      UPDATE public.products
      SET stock = GREATEST(0, stock + COALESCE((p->>'delta')::int, 0)),
          updated_at = ts
      WHERE id = p->>'productId';

    ELSIF mut_type = 'CREATE_PRODUCT' THEN
      INSERT INTO public.products (id, name, category, cost_price, sell_price, stock, min_stock, unit, updated_at)
      VALUES (
        p->>'id', p->>'name', COALESCE(p->>'category', 'Despensa'),
        COALESCE((p->>'cost_price')::numeric, 0),
        COALESCE((p->>'sell_price')::numeric, 0),
        GREATEST(0, COALESCE((p->>'stock')::int, 0)),
        COALESCE((p->>'min_stock')::int, 5),
        COALESCE(p->>'unit', 'pza'), ts
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name, category = EXCLUDED.category,
        cost_price = EXCLUDED.cost_price, sell_price = EXCLUDED.sell_price,
        stock = EXCLUDED.stock, min_stock = EXCLUDED.min_stock, updated_at = EXCLUDED.updated_at;

    ELSIF mut_type = 'RECORD_SALE' THEN
      FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(p->'items', '[]'::jsonb))
      LOOP
        UPDATE public.products
        SET stock = GREATEST(0, stock - COALESCE((item->>'qty')::int, 0)),
            updated_at = ts
        WHERE id = item->>'productId';
      END LOOP;

      INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id, created_at)
      VALUES (
        p->>'id', 'venta', COALESCE(p->>'description', 'Venta rápida'),
        COALESCE((p->>'total')::numeric, 0),
        COALESCE((p->>'costTotal')::numeric, 0),
        COALESCE(p->>'paymentMethod', 'efectivo'),
        NULLIF(p->>'customerId', ''), ts
      )
      ON CONFLICT (id) DO NOTHING;

      IF (p->>'paymentMethod') = 'fiado' AND NULLIF(p->>'customerId', '') IS NOT NULL THEN
        UPDATE public.customers
        SET balance = balance + COALESCE((p->>'total')::numeric, 0),
            last_activity = 'Último fiado: Hoy',
            updated_at = ts
        WHERE id = p->>'customerId';
      END IF;

    ELSIF mut_type = 'UPDATE_ORDER_STATUS' THEN
      UPDATE public.whatsapp_orders
      SET status = p->>'status', updated_at = ts
      WHERE id = p->>'orderId';

      IF (p->>'status') = 'entregado' THEN
        SELECT * INTO ord_rec FROM public.whatsapp_orders WHERE id = p->>'orderId';
        IF FOUND THEN
          INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id, created_at)
          VALUES (
            'tx-ord-' || ord_rec.id, 'venta',
            'Pedido WhatsApp #' || ord_rec.order_number || ' (' || ord_rec.customer_name || ')',
            ord_rec.total, ROUND(ord_rec.total * 0.76, 2), 'efectivo', NULL, ts
          )
          ON CONFLICT (id) DO NOTHING;
        END IF;
      END IF;

    ELSIF mut_type = 'CREATE_CUSTOMER' THEN
      INSERT INTO public.customers (id, name, phone, balance, credit_limit, note, last_activity, updated_at)
      VALUES (
        p->>'id', p->>'name', COALESCE(p->>'phone', ''),
        GREATEST(0, COALESCE((p->>'balance')::numeric, 0)),
        COALESCE((p->>'credit_limit')::numeric, 1000),
        COALESCE(p->>'note', ''), 'Cuenta creada hoy', ts
      )
      ON CONFLICT (id) DO NOTHING;

    ELSIF mut_type = 'FIADO_ENTRY' THEN
      UPDATE public.customers
      SET balance = balance + GREATEST(0, COALESCE((p->>'amount')::numeric, 0)),
          last_activity = 'Último fiado: Hoy', updated_at = ts
      WHERE id = p->>'customerId';

      INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id, created_at)
      VALUES (
        p->>'id', 'fiado', COALESCE(p->>'description', 'Fiado anotado'),
        GREATEST(0, COALESCE((p->>'amount')::numeric, 0)),
        ROUND(GREATEST(0, COALESCE((p->>'amount')::numeric, 0)) * 0.76, 2),
        'fiado', p->>'customerId', ts
      )
      ON CONFLICT (id) DO NOTHING;

    ELSIF mut_type = 'ABONO_ENTRY' THEN
      UPDATE public.customers
      SET balance = GREATEST(0, balance - GREATEST(0, COALESCE((p->>'amount')::numeric, 0))),
          last_activity = 'Último abono: Hoy', updated_at = ts
      WHERE id = p->>'customerId';

      INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id, created_at)
      VALUES (
        p->>'id', 'abono', COALESCE(p->>'description', 'Abono registrado'),
        GREATEST(0, COALESCE((p->>'amount')::numeric, 0)), 0,
        'efectivo', p->>'customerId', ts
      )
      ON CONFLICT (id) DO NOTHING;

    ELSIF mut_type = 'RECORD_EXPENSE' THEN
      INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id, created_at)
      VALUES (
        p->>'id',
        CASE WHEN (p->>'type') = 'surtido' THEN 'surtido' ELSE 'gasto' END,
        COALESCE(p->>'description', 'Gasto operativo'),
        GREATEST(0, COALESCE((p->>'amount')::numeric, 0)), 0, 'efectivo', NULL, ts
      )
      ON CONFLICT (id) DO NOTHING;

    ELSIF mut_type = 'SAVE_DAILY_COUNT' THEN
      FOR item IN SELECT * FROM jsonb_array_elements(COALESCE(p->'counts', '[]'::jsonb))
      LOOP
        UPDATE public.products
        SET stock = GREATEST(0, COALESCE((item->>'actualStock')::int, 0)),
            updated_at = ts
        WHERE id = item->>'productId';
      END LOOP;

      INSERT INTO public.daily_stock_checks (id, check_date, notes, discrepancies, created_at)
      VALUES (
        p->>'id',
        COALESCE((p->>'check_date')::date, CURRENT_DATE),
        COALESCE(p->>'notes', ''),
        COALESCE(p->'counts', '[]'::jsonb), ts
      )
      ON CONFLICT (id) DO NOTHING;
    END IF;

    INSERT INTO public.processed_mutations (mutation_id, processed_at)
    VALUES (mut_id, now());

    applied_ids := array_append(applied_ids, mut_id);
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'appliedIds', to_jsonb(applied_ids));
END;
$$;

-- 6. Seed Sample Data (runs safely without overwriting existing rows)
INSERT INTO public.products (id, name, category, cost_price, sell_price, stock, min_stock, unit) VALUES
  ('prod-1', 'Leche Entera Alpura 1 L', 'Lácteos', 22.00, 28.50, 4, 6, 'pza'),
  ('prod-2', 'Huevo Blanco (Kilo)', 'Básicos', 36.00, 46.00, 22, 8, 'kg'),
  ('prod-3', 'Aceite Nutrioli 946 ml', 'Despensa', 34.00, 44.00, 0, 5, 'pza'),
  ('prod-4', 'Refresco Cola 2.5 L', 'Bebidas', 29.50, 39.00, 18, 6, 'pza'),
  ('prod-5', 'Pan de Caja Grande', 'Panadería', 38.00, 49.00, 3, 5, 'pza'),
  ('prod-6', 'Bolsa Botana Grande', 'Botanas', 21.00, 30.00, 14, 5, 'pza')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.customers (id, name, phone, balance, credit_limit, note, last_activity) VALUES
  ('cust-1', 'Doña Rosa Pérez', '525510000001', 680.00, 1000.00, 'Límite $1,000', 'Último fiado: Ayer'),
  ('cust-2', 'Taller Mecánico El Güero', '525510000002', 920.00, 1500.00, 'Semanal', 'Último fiado: Hoy 10:15 AM'),
  ('cust-3', 'Familia Hernández', '525510000003', 310.00, 800.00, 'Al corriente', 'Último abono: Hace 3 días')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.whatsapp_orders (id, order_number, customer_name, customer_phone, delivery_info, items, total, status) VALUES
  ('ord-104', 104, 'Sra. Lupita Martínez', '525510000011', 'Calle Morelos #42', '["2 Leche entera Alpura 1 L", "1 kg Huevo blanco", "1 Pan de caja grande"]'::jsonb, 245.00, 'nuevo'),
  ('ord-103', 103, 'Carlos Ramírez', '525510000012', 'Pasa a recoger', '["2 Refresco Cola 2.5 L", "2 Bolsas botana grande"]'::jsonb, 138.00, 'nuevo')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.transactions (id, type, description, amount, cost_amount, payment_method, customer_id) VALUES
  ('tx-1', 'venta', 'Ventas turno matutino (38 tickets)', 4820.00, 3680.00, 'efectivo', NULL),
  ('tx-2', 'surtido', 'Surtido proveedor lácteos y pan', 3680.00, 0.00, 'efectivo', NULL),
  ('tx-3', 'abono', 'Abonos cobrados esta semana', 1860.00, 0.00, 'efectivo', 'cust-3')
ON CONFLICT (id) DO NOTHING;