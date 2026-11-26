-- Dados de TESTE: 3 categorias, 5 produtos, 2 rolos por produto, 1 cupom.
-- Rodar depois do schema.sql, uma única vez. Não usar em produção.
BEGIN;

INSERT INTO store_settings (key, value) VALUES
  ('store.name', '"Loja Demo"'),
  -- Loja de teste vende por metro, com estoque em centímetros.
  ('stock.unit', '{"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}'),
  ('pricing.pix_discount_bps', '0'),
  ('pricing.card_surcharge_bps', '0'),
  ('checkout.reservation_ttl_minutes', '30');

INSERT INTO categories (name, slug, position) VALUES
  ('Algodão', 'algodao', 1),
  ('Linho', 'linho', 2),
  ('Malhas', 'malhas', 3);

INSERT INTO products (
  category_id, name, slug, short_description, description,
  price_cents, compare_at_price_cents,
  specs,
  weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit,
  featured
)
SELECT c.id, p.name, p.slug, p.short_description, p.short_description,
       p.price, p.compare_at,
       jsonb_build_object('Composição', p.composition, 'Gramatura', p.gsm || ' g/m²', 'Largura', p.width || ' cm'),
       p.weight, 35, 25, p.height, p.featured
FROM (VALUES
  ('algodao', 'Tricoline Lisa',        'tricoline-lisa',        'Tricoline de algodão para camisaria e patchwork', 2490, NULL::int, '100% algodão',               120, 150, 180, 8,  true),
  ('algodao', 'Sarja Leve',            'sarja-leve',            'Sarja leve para calças e uniformes',              3990, 4590,      '97% algodão, 3% elastano',   220, 160, 352, 14, false),
  ('linho',   'Linho Puro',            'linho-puro',            'Linho de caimento leve',                          8990, NULL,      '100% linho',                 180, 140, 252, 10, true),
  ('linho',   'Linho Misto',           'linho-misto',           'Linho com viscose, amassa menos',                 5490, NULL,      '55% linho, 45% viscose',     170, 145, 247, 10, false),
  ('malhas',  'Meia Malha Penteada',   'meia-malha-penteada',   'Malha macia para camisetas',                      3290, NULL,      '100% algodão penteado',      160, 120, 192, 9,  false)
) AS p(category, name, slug, short_description, price, compare_at, composition, gsm, width, weight, height, featured)
JOIN categories c ON c.slug = p.category;

INSERT INTO product_option_groups (product_id, name)
SELECT id, 'Cor' FROM products;

INSERT INTO product_option_values (group_id, value, position)
SELECT g.id, v.value, v.position
FROM (VALUES
  ('tricoline-lisa', 'Azul', 1), ('tricoline-lisa', 'Branco', 2),
  ('sarja-leve', 'Cáqui', 1),
  ('linho-puro', 'Cru', 1), ('linho-puro', 'Terracota', 2),
  ('linho-misto', 'Areia', 1),
  ('meia-malha-penteada', 'Preto', 1)
) AS v(slug, value, position)
JOIN products p ON p.slug = v.slug
JOIN product_option_groups g ON g.product_id = p.id AND g.name = 'Cor';

INSERT INTO product_variants (product_id, sku, option_values)
SELECT p.id, v.sku, jsonb_build_object('Cor', v.color)
FROM (VALUES
  ('tricoline-lisa', 'TRI-AZUL', 'Azul'),
  ('tricoline-lisa', 'TRI-BRANCO', 'Branco'),
  ('sarja-leve', 'SAR-CAQUI', 'Cáqui'),
  ('linho-puro', 'LIN-CRU', 'Cru'),
  ('linho-puro', 'LIN-TERRACOTA', 'Terracota'),
  ('linho-misto', 'LMI-AREIA', 'Areia'),
  ('meia-malha-penteada', 'MMP-PRETO', 'Preto')
) AS v(slug, sku, color)
JOIN products p ON p.slug = v.slug;

-- Dois rolos por produto. A entrada de estoque é uma linha no ledger.
WITH rolls(sku, code, lot_code, quantity) AS (VALUES
  ('TRI-AZUL', 'R-0001', 'B2301', 5000),
  ('TRI-BRANCO', 'R-0002', 'B2302', 4000),
  ('SAR-CAQUI', 'R-0003', 'B1180', 3000),
  ('SAR-CAQUI', 'R-0004', 'B1195', 2500),
  ('LIN-CRU', 'R-0005', 'L0042', 2000),
  ('LIN-TERRACOTA', 'R-0006', 'L0051', 1500),
  ('LMI-AREIA', 'R-0007', 'L0107', 3500),
  ('LMI-AREIA', 'R-0008', 'L0107', 800),
  ('MMP-PRETO', 'R-0009', 'M7701', 6000),
  ('MMP-PRETO', 'R-0010', 'M7715', 6000)
),
inserted AS (
  INSERT INTO stock_units (variant_id, code, lot_code)
  SELECT v.id, r.code, r.lot_code FROM rolls r JOIN product_variants v ON v.sku = r.sku
  RETURNING id, code
)
INSERT INTO stock_ledger (stock_unit_id, entry_type, quantity, reason)
SELECT i.id, 'receipt', r.quantity, 'Carga inicial de teste'
FROM inserted i JOIN rolls r ON r.code = i.code;

INSERT INTO coupons (code, type, percent_bps, min_order_cents, usage_limit)
VALUES ('BEMVINDO10', 'percent', 1000, 5000, 100);

COMMIT;
