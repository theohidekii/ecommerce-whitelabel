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

-- Opcionais: sem a linha, o item não aparece na loja. Descomente e preencha.
-- INSERT INTO store_settings (key, value) VALUES
--   ('store.domain', '"loja.example.com"'),
--   ('store.logo_url', '"https://cdn.example.com/logo.png"'),
--   ('store.footer_text', '"Texto do rodapé."'),
--   ('contact.email', '"contato@example.com"'),
--   ('contact.phone', '"(00) 0000-0000"'),
--   ('contact.whatsapp', '"(00) 00000-0000"'),
--   ('contact.address', '"Rua, número, cidade"'),
--   ('shipping.policy_text', '"Prazos e regras de entrega."');
