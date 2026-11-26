-- Regras que o Drizzle não expressa: updated_at, tabelas de somente inclusão,
-- estoque nunca negativo, reservas e visões de saldo.

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'updated_at'
      AND table_name NOT IN ('stock_ledger', 'audit_log')
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t || '_set_updated_at', t
    );
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% é uma tabela de somente inclusão (% bloqueado)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation', CONSTRAINT = TG_TABLE_NAME || '_append_only';
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_append_only BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER stock_ledger_no_truncate BEFORE TRUNCATE ON stock_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
-- Trava o lote com uma escrita real: serializa compras simultâneas em READ COMMITTED
-- e gera erro de serialização (em vez de venda dupla) em níveis mais altos.
-- Quem reservar vários lotes na mesma transação deve fazê-lo em ordem de id.
CREATE FUNCTION lock_stock_unit(p_unit bigint) RETURNS stock_units LANGUAGE plpgsql AS $$
DECLARE
  unit stock_units;
BEGIN
  UPDATE stock_units SET updated_at = now() WHERE id = p_unit RETURNING * INTO unit;
  RETURN unit;
END $$;
--> statement-breakpoint
CREATE FUNCTION stock_unit_balance(p_unit bigint) RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(sum(quantity), 0)::bigint FROM stock_ledger WHERE stock_unit_id = p_unit;
$$;
--> statement-breakpoint
CREATE FUNCTION stock_unit_reserved(p_unit bigint, p_ignore_reservation bigint) RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(sum(quantity), 0)::bigint FROM reservations
  WHERE stock_unit_id = p_unit
    AND status = 'active'
    AND expires_at > clock_timestamp()
    AND id IS DISTINCT FROM p_ignore_reservation;
$$;
--> statement-breakpoint
CREATE FUNCTION guard_stock_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_balance bigint;
BEGIN
  PERFORM lock_stock_unit(NEW.stock_unit_id);

  IF NEW.reservation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM reservations
    WHERE id = NEW.reservation_id AND stock_unit_id = NEW.stock_unit_id
  ) THEN
    RAISE EXCEPTION 'A reserva % não pertence ao lote %', NEW.reservation_id, NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_ledger_reservation_unit';
  END IF;

  new_balance := stock_unit_balance(NEW.stock_unit_id) + NEW.quantity;

  IF new_balance < 0 THEN
    RAISE EXCEPTION 'Estoque insuficiente no lote %', NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  -- Uma venda não pode consumir o que está reservado para outro pedido.
  -- Perdas e ajustes refletem o físico e por isso podem.
  IF NEW.entry_type = 'sale'
     AND new_balance < stock_unit_reserved(NEW.stock_unit_id, NEW.reservation_id) THEN
    RAISE EXCEPTION 'O lote % está reservado para outro pedido', NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER stock_ledger_guard BEFORE INSERT ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION guard_stock_ledger();
--> statement-breakpoint
CREATE FUNCTION guard_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  unit stock_units;
  available bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'active' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Reserva % já foi encerrada', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'reservations_closed';
  END IF;

  IF NEW.status <> 'active' THEN
    NEW.closed_at := coalesce(NEW.closed_at, now());
    RETURN NEW;
  END IF;

  IF NEW.expires_at <= clock_timestamp() THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'A reserva precisa expirar no futuro'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'reservations_expiry_future';
    END IF;
    RETURN NEW;
  END IF;

  unit := lock_stock_unit(NEW.stock_unit_id);

  IF unit.id IS NOT NULL AND NOT unit.sellable THEN
    RAISE EXCEPTION 'O lote % está bloqueado para venda', unit.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_unit_blocked';
  END IF;

  available := stock_unit_balance(NEW.stock_unit_id)
             - stock_unit_reserved(NEW.stock_unit_id, NEW.id);

  IF NEW.quantity > available THEN
    RAISE EXCEPTION 'Estoque insuficiente no lote %: % disponíveis, % pedidos',
      NEW.stock_unit_id, available, NEW.quantity
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER reservations_guard BEFORE INSERT OR UPDATE ON reservations
  FOR EACH ROW EXECUTE FUNCTION guard_reservation();
--> statement-breakpoint
-- Chamada periodicamente pelo job de expiração.
CREATE FUNCTION release_expired_reservations() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  released integer;
BEGIN
  UPDATE reservations SET status = 'expired', closed_at = now()
  WHERE status = 'active' AND expires_at <= clock_timestamp();
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released;
END $$;
--> statement-breakpoint
CREATE VIEW stock_unit_availability AS
SELECT
  u.id AS stock_unit_id,
  u.variant_id,
  u.code,
  u.lot_code,
  u.sellable,
  b.balance,
  r.reserved,
  CASE WHEN u.sellable THEN greatest(b.balance - r.reserved, 0) ELSE 0 END AS available
FROM stock_units u
CROSS JOIN LATERAL (
  SELECT coalesce(sum(quantity), 0)::integer AS balance
  FROM stock_ledger WHERE stock_unit_id = u.id
) b
CROSS JOIN LATERAL (
  SELECT coalesce(sum(quantity), 0)::integer AS reserved
  FROM reservations
  WHERE stock_unit_id = u.id AND status = 'active' AND expires_at > now()
) r;
--> statement-breakpoint
-- largest_lot: maior quantidade que sai de um único lote.
CREATE VIEW variant_availability AS
SELECT
  v.id AS variant_id,
  coalesce(sum(a.available), 0)::integer AS available,
  coalesce(max(a.available), 0)::integer AS largest_lot
FROM product_variants v
LEFT JOIN stock_unit_availability a ON a.variant_id = v.id
GROUP BY v.id;
--> statement-breakpoint
-- Produto novo herda a unidade padrão da loja (store_settings 'stock.unit') no
-- que não for informado. Mínimo, passo e lote único da loja só valem para
-- produtos na mesma escala.
CREATE FUNCTION fill_product_unit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  store jsonb;
  same boolean;
BEGIN
  SELECT value INTO store FROM store_settings WHERE key = 'stock.unit';
  NEW.unit_scale := coalesce(NEW.unit_scale, (store->>'scale')::integer, 1);
  same := NEW.unit_scale = coalesce((store->>'scale')::integer, 1);
  NEW.unit_symbol := coalesce(NEW.unit_symbol, CASE WHEN same THEN store->>'symbol' END, 'un');
  NEW.min_quantity := coalesce(NEW.min_quantity, CASE WHEN same THEN (store->>'min')::integer END, 1);
  NEW.quantity_step := coalesce(NEW.quantity_step, CASE WHEN same THEN (store->>'step')::integer END, 1);
  NEW.single_lot := coalesce(NEW.single_lot, CASE WHEN same THEN (store->>'singleLot')::boolean END, false);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER products_fill_unit BEFORE INSERT ON products
  FOR EACH ROW EXECUTE FUNCTION fill_product_unit();
--> statement-breakpoint
-- Mudar a escala reinterpretaria quantidades já registradas.
CREATE FUNCTION guard_product_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM stock_ledger l
    JOIN stock_units u ON u.id = l.stock_unit_id
    JOIN product_variants v ON v.id = u.variant_id
    WHERE v.product_id = OLD.id
  ) OR EXISTS (SELECT 1 FROM order_items WHERE product_id = OLD.id) THEN
    RAISE EXCEPTION 'O produto % já tem estoque ou pedidos: a escala da unidade não pode mudar', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_unit_scale_locked';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER products_guard_unit BEFORE UPDATE OF unit_scale ON products
  FOR EACH ROW WHEN (NEW.unit_scale IS DISTINCT FROM OLD.unit_scale)
  EXECUTE FUNCTION guard_product_unit();
--> statement-breakpoint
CREATE FUNCTION fill_order_item_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit_scale IS NULL THEN
    SELECT unit_scale INTO NEW.unit_scale FROM products WHERE id = NEW.product_id;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER order_items_fill_unit BEFORE INSERT ON order_items
  FOR EACH ROW EXECUTE FUNCTION fill_order_item_unit();
