-- Configuração inicial de uma loja nova. EDITE os valores antes de rodar, ou
-- altere depois (veja o README). Textos entre aspas são JSON: '"texto"'.
INSERT INTO store_settings (key, value) VALUES
  ('store.name', '"Minha Loja"'),

  -- Cores em hexadecimal
  ('theme.colors', '{
    "primary": "#1f2937",
    "primaryForeground": "#ffffff",
    "background": "#ffffff",
    "foreground": "#111827",
    "muted": "#f3f4f6",
    "mutedForeground": "#4b5563",
    "border": "#e5e7eb"
  }'),

  -- Preço: 100 = 1%. Zero = sem desconto no PIX e sem acréscimo no cartão.
  ('pricing.pix_discount_bps', '0'),
  ('pricing.card_surcharge_bps', '0'),

  -- Unidade padrão dos produtos novos. ESCOLHA a do cliente antes de cadastrar produtos.
  --   por unidade: {"symbol":"un","scale":1,"min":1,"step":1,"singleLot":false}
  --   por metro:   {"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}
  --   por quilo:   {"symbol":"kg","scale":1000,"min":100,"step":100,"singleLot":false}
  ('stock.unit', '{"symbol":"un","scale":1,"min":1,"step":1,"singleLot":false}'),

  ('checkout.reservation_ttl_minutes', '30');

-- Frete: sem a linha, o checkout não consegue cotar a entrega. Veja o README.
-- INSERT INTO store_settings (key, value) VALUES ('shipping.config', '{
--   "originZip": "00000000",
--   "services": ["1", "2"],
--   "pickup": {"name": "Retirada na loja", "description": "Combinar horário"},
--   "freeAboveCents": null,
--   "table": [{"id": "economico", "name": "Econômico", "zipFrom": "00000000", "zipTo": "99999999",
--              "days": "5 a 10 dias úteis", "bands": [{"maxGrams": 1000, "cents": 2500}]}]
-- }');

-- Limites de quem fecha pedido e não paga. Sem a linha: 3 abertos, 10 por dia, sem teto de valor.
-- INSERT INTO store_settings (key, value) VALUES
--   ('checkout.hold_limits', '{"openOrders":3,"dailyCheckouts":10,"openCents":null}');

-- Pedido sem pagamento é cancelado após estas horas (0 = nunca). Sem a linha: 24. Também no painel.
-- INSERT INTO store_settings (key, value) VALUES ('checkout.cancel_unpaid_after_hours', '24');

-- Medição de audiência (também no painel). Sem as linhas: só cookies necessários.
-- INSERT INTO store_settings (key, value) VALUES
--   ('analytics.ga4_id', '"G-XXXXXXXXXX"'),
--   ('analytics.meta_pixel_id', '"000000000000000"');

-- Opcionais: sem a linha, o item não aparece na loja. Descomente e preencha.
-- INSERT INTO store_settings (key, value) VALUES
--   ('store.domain', '"loja.example.com"'),
--   ('legal.name', '"Razão social ou nome completo"'),  -- obrigatório para vender
--   ('legal.document', '"CNPJ ou CPF válido"'),         -- obrigatório para vender
--   ('store.logo_url', '"https://cdn.example.com/logo.png"'),
--   ('store.footer_text', '"Texto do rodapé."'),
--   ('contact.email', '"contato@example.com"'),
--   ('contact.phone', '"(00) 0000-0000"'),
--   ('contact.whatsapp', '"(00) 00000-0000"'),
--   ('contact.address', '"Rua, número, cidade"'),
--   ('shipping.policy_text', '"Prazos e regras de entrega."');
