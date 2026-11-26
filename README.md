# E-commerce white-label

Modelo de loja virtual para reaproveitar entre clientes. O código é o mesmo para todos; cada
cliente tem **um banco** e **um deploy** próprios. Nome, cores, textos, contato e regras de preço e
corte ficam no banco, nunca no código.

> **A unidade de venda é escolhida por cliente**: unidade, metro, quilo ou outra. Escolha antes de
> cadastrar produtos: veja [Unidade de venda](#unidade-de-venda).

> **Ainda não dá para vender com esta versão.** Ela mostra o catálogo; carrinho, pagamento e painel
> ainda não existem.

## Sumário

1. [O que já funciona](#o-que-já-funciona)
2. [Requisitos](#requisitos)
3. [Começar na sua máquina](#começar-na-sua-máquina)
4. [Banco de dados](#banco-de-dados)
5. [Variáveis de ambiente](#variáveis-de-ambiente)
6. [Configurar a loja](#configurar-a-loja)
7. [Unidade de venda](#unidade-de-venda)
8. [Cadastrar produtos](#cadastrar-produtos)
9. [Estoque](#estoque)
10. [Fotos](#fotos)
11. [Publicar](#publicar)
12. [Novo cliente: passo a passo](#novo-cliente-passo-a-passo)
13. [Desenvolvimento](#desenvolvimento)
14. [Problemas comuns](#problemas-comuns)

## O que já funciona

| Parte | Estado |
|---|---|
| Estrutura do banco, com estoque protegido contra saldo negativo e venda dupla | Pronto |
| Configuração e tema por cliente | Pronto |
| Vitrine: início, listagem com filtros e busca, página do produto | Pronto |
| Envio de fotos para o Cloudflare R2 | Pronto, ainda não testado em um bucket real |
| Estoque pelo terminal: entrada, perda, ajuste e bloqueio de lotes | Pronto |
| Reserva, baixa e devolução de estoque por pedido | Pronto no código; o checkout ainda não existe para acionar |
| Carrinho, cupons, frete, checkout e pagamento | Falta |
| Pedidos, e-mails, automações | Falta |
| Login e painel administrativo | Falta |
| Backup e proteção contra abuso | Falta |

## Requisitos

- [Node.js](https://nodejs.org) 22 ou mais novo
- [pnpm](https://pnpm.io) 10 (`corepack enable` já o disponibiliza)
- PostgreSQL (testado na versão 17)
- Docker, opcional: para um banco local e para os testes
- Conta no Cloudflare R2, opcional: para as fotos

## Começar na sua máquina

Os comandos são para PowerShell, na raiz do projeto.

**1. Baixar e instalar**

```powershell
git clone https://github.com/theohidekii/ecommerce-whitelabel
```

```powershell
cd ecommerce-whitelabel
```

```powershell
pnpm install
```

**2. Criar um banco local** (pule se já tiver um Postgres vazio)

```powershell
docker run -d --name loja-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=loja -p 127.0.0.1:55432:5432 postgres:17-alpine
```

**3. Configurar o banco** (aguarde alguns segundos depois do passo 2)

```powershell
docker cp database/setup.sql loja-db:/tmp/setup.sql
```

```powershell
docker exec loja-db psql -U postgres -d loja -v ON_ERROR_STOP=1 -f /tmp/setup.sql
```

**4. Criar o `.env`**

```powershell
Copy-Item .env.example .env
```

Abra o `.env` e ajuste a linha:

```
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/loja
```

**5. Rodar**

```powershell
pnpm dev
```

Abra o endereço que aparecer no terminal (normalmente `http://localhost:3000`). A loja sobe vazia,
com o nome "Minha Loja".

## Banco de dados

### A query única: [database/setup.sql](database/setup.sql)

Um só arquivo configura o banco de uma loja nova: tabelas, índices, regras de estoque, fila de
tarefas e a configuração inicial. Ele roda dentro de uma transação: ou aplica tudo, ou nada.

- Rode **uma única vez**, em um banco **vazio**. Rodar de novo dá erro e não altera nada.
- Para já nascer com os dados do cliente, copie o arquivo e edite a seção
  **configuração inicial**, no fim.
- Não traz produtos, usuários nem dados de teste.

Com `psql`:

```powershell
psql "$env:DATABASE_URL" -v ON_ERROR_STOP=1 -f database/setup.sql
```

Sem `psql`: abra o editor SQL do seu provedor, cole o conteúdo inteiro do arquivo e execute.

> **Se o banco for no Supabase** (ou outro serviço que expõe o schema `public` por API): as tabelas
> são criadas **sem Row Level Security**. Antes de usar com dados reais, desligue a Data API do
> projeto ou ative RLS em todas as tabelas. A loja acessa o banco só pela `DATABASE_URL`. O script
> foi testado em Postgres 17 local, não nesses provedores.

### Os outros arquivos SQL

| Arquivo | Uso |
|---|---|
| [database/setup.sql](database/setup.sql) | **O que usar em um cliente novo** |
| [packages/db/schema.sql](packages/db/schema.sql) | Só a estrutura, sem configuração |
| [packages/db/initial-settings.sql](packages/db/initial-settings.sql) | Origem da configuração inicial |
| [packages/db/seed.sql](packages/db/seed.sql) | Dados de **teste** (uma loja que vende por metro). Roda sobre `schema.sql`, não sobre `setup.sql`. Nunca em produção |

`setup.sql` e `schema.sql` são gerados: veja [Alterar o banco](#alterar-o-banco).

### O que o banco garante

- O histórico de estoque e a auditoria só aceitam inclusão.
- O saldo de um lote nunca fica negativo, nem com duas compras ao mesmo tempo.
- Uma reserva não passa do disponível, e a venda não consome a reserva de outro pedido.
- O total do pedido precisa bater com subtotal, descontos, acréscimo e frete.

A lista de tabelas e decisões está em [docs/inventario-tabelas.md](docs/inventario-tabelas.md).

## Variáveis de ambiente

O `.env` fica na raiz e **nunca** vai para o git.

| Variável | Para quê | Situação |
|---|---|---|
| `DATABASE_URL` | Banco do cliente | **Obrigatória** |
| `STORE_NAME`, `STORE_DOMAIN` | Reserva, se o banco não definir nome e domínio | Opcional |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Enviar fotos | Para fotos |
| `R2_PUBLIC_URL` | Endereço público do bucket, para exibir fotos | Para fotos |
| `CREDENTIALS_KEY` | Cifrar segredos guardados no banco | Ainda não usada |
| `MERCADOPAGO_*`, `MELHORENVIO_TOKEN`, `SMTP_*`, `N8N_WEBHOOK_URL` | Integrações futuras | Ainda não usadas |

## Configurar a loja

Tudo fica na tabela `store_settings`. O site reflete uma mudança em até 1 minuto, sem novo deploy.

| Chave | O que faz | Sem a chave |
|---|---|---|
| `store.name`, `store.domain` | Nome e domínio | `STORE_NAME`/`STORE_DOMAIN`; nome "Loja" |
| `store.logo_url` | Caminho do site (`/logo.png`) ou URL `https` | Mostra o nome |
| `store.footer_text`, `shipping.policy_text` | Textos do rodapé e de entrega | Ocultos |
| `contact.email`, `contact.phone`, `contact.whatsapp`, `contact.address` | Contato | Ocultos |
| `theme.colors` | Cores em hexadecimal: `primary`, `primaryForeground`, `background`, `foreground`, `muted`, `mutedForeground`, `border` | Tema neutro |
| `pricing.pix_discount_bps` | Desconto no PIX (100 = 1%) | 0 |
| `pricing.card_surcharge_bps` | Acréscimo no cartão (100 = 1%) | 0 |
| `stock.unit` | [Unidade de venda](#unidade-de-venda) dos produtos novos | Por unidade |
| `checkout.reservation_ttl_minutes` | Validade da reserva de estoque | 30 |

As taxas de PIX e cartão já são lidas, mas só passam a ser **calculadas** quando o carrinho existir.

### Pelo terminal (recomendado: valida antes de gravar)

Copie [docs/loja.exemplo.json](docs/loja.exemplo.json), preencha e rode:

```powershell
pnpm store:configure caminho/loja.json
```

Só as chaves presentes no arquivo mudam. Qualquer erro cancela tudo.

### Direto no banco

```sql
INSERT INTO store_settings (key, value) VALUES
  ('store.name', '"Nome do Cliente"'),
  ('stock.unit', '{"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}')
ON CONFLICT (key) DO UPDATE SET value = excluded.value;
```

Os valores são JSON: texto vai entre aspas duplas (`'"texto"'`), número sem elas. Cor ou logo
inválidos são ignorados, com aviso no log. Regra de preço, unidade ou reserva inválida gera erro na
loja, para ela nunca usar um número que ninguém escolheu.

## Unidade de venda

O preço é cobrado por **unidade de venda** e o estoque é contado em **inteiros** de uma medida que
pode ser menor. A chave `stock.unit` define o padrão da loja:

| Campo | O que é |
|---|---|
| `symbol` | Como aparece na loja: `un`, `m`, `kg`... |
| `scale` | Quantas unidades de estoque formam uma unidade de venda |
| `min` | Quantidade mínima por item, **em unidades de estoque** |
| `step` | De quanto em quanto aumentar, a partir do mínimo |
| `singleLot` | `true`: a quantidade de um item sai de um único lote (ex.: corte de um rolo) |

| Tipo de loja | Valor de `stock.unit` | Estoque contado em |
|---|---|---|
| Por unidade | `{"symbol":"un","scale":1,"min":1,"step":1,"singleLot":false}` | unidades |
| Por metro, mínimo 0,5 m, passos de 10 cm | `{"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}` | centímetros |
| Por quilo, mínimo 100 g | `{"symbol":"kg","scale":1000,"min":100,"step":100,"singleLot":false}` | gramas |

Cada produto **copia** esse padrão quando é criado, nas colunas `unit_symbol`, `unit_scale`,
`min_quantity`, `quantity_step` e `single_lot`. Por isso:

- Para um produto diferente do padrão, informe essas colunas na inclusão. Em outra escala, mínimo e
  passo valem 1 se não forem informados.
- Mudar `stock.unit` depois **não** altera produtos já cadastrados; atualize-os se precisar.
- A **escala** de um produto não muda depois que ele tem estoque ou pedidos.

## Cadastrar produtos

Ainda não há painel. Produtos entram por SQL. Todo produto precisa de **categoria** e de ao menos
**uma variante**. Preços em **centavos**.

Exemplo completo (troque os valores):

<!-- exemplo-produto -->
```sql
BEGIN;

INSERT INTO categories (name, slug) VALUES ('Categoria Exemplo', 'categoria-exemplo');

INSERT INTO products (
  category_id, name, slug, price_cents, specs,
  weight_grams_per_unit, package_length_cm, package_width_cm, package_height_mm_per_unit
)
SELECT id, 'Produto Exemplo', 'produto-exemplo',
       2490,                       -- R$ 24,90 por unidade de venda
       '{"Material": "Exemplo"}',  -- ficha técnica livre
       200,                        -- peso de uma unidade de venda, em gramas (frete)
       35,                         -- comprimento do pacote, em cm
       25,                         -- largura do pacote, em cm
       8                           -- altura que cada unidade soma ao pacote, em mm
FROM categories WHERE slug = 'categoria-exemplo';

-- Variante padrão. Com cores ou tamanhos, crie uma variante por combinação
-- (veja packages/db/seed.sql).
INSERT INTO product_variants (product_id, sku)
SELECT id, 'EXEMPLO-1' FROM products WHERE slug = 'produto-exemplo';

COMMIT;
```

`slug` usa letras minúsculas, números e hífen.

## Estoque

O estoque fica em **lotes** (uma remessa, caixa ou rolo). O saldo é a soma do histórico, que nunca
é editado: erros se corrigem com um novo lançamento. No terminal, as quantidades são digitadas na
unidade de venda:

```powershell
pnpm stock entrada EXEMPLO-1 30 --codigo LOTE-0001
```

```powershell
pnpm stock listar
```

| Comando | Para quê |
|---|---|
| `pnpm stock entrada SKU QTD [--codigo C] [--lote L] [--local P] [--motivo M]` | Entrada de um lote novo |
| `pnpm stock listar [SKU]` | Saldo, reservado e disponível por lote |
| `pnpm stock perda CODIGO QTD --motivo "..."` | Avaria ou extravio |
| `pnpm stock ajuste CODIGO +QTD --motivo "..."` | Correção de contagem; para diminuir, `-QTD` |
| `pnpm stock bloquear CODIGO` e `pnpm stock liberar CODIGO` | Tira ou devolve um lote à venda |
| `pnpm stock expirar` | Encerra reservas vencidas (o servidor já faz isso a cada minuto) |

### No checkout (para quem programa)

`packages/db/src/stock.ts` tem o ciclo de estoque de um pedido, ainda sem tela que o acione:

| Momento | Função |
|---|---|
| Entrou no checkout | `reserveOrderStock` (tudo ou nada; chamar de novo renova) |
| Desistiu | `releaseOrderReservations` |
| Pagamento confirmado | `confirmOrderSale` (repetir não baixa de novo) |
| Devolução depois de pago | `returnOrderStock` |
| Cancelamento em qualquer momento | `cancelOrderStock` |

Com `singleLot`, é usado o menor lote que comporta o item, para sobrar menos retalho. Sem ele, o
mais antigo primeiro. Se o pagamento chegar depois de a reserva vencer, o sistema tenta reservar de
novo; sem estoque, devolve o erro `insufficient` e o pedido precisa de atendimento.

## Fotos

1. Crie um bucket no Cloudflare R2, com um endereço público (domínio próprio ou `r2.dev`).
2. Preencha as variáveis `R2_*` no `.env`.
3. Envie na ordem desejada (JPEG, PNG ou WebP, até 10 MB cada):

```powershell
pnpm product:images produto-exemplo foto1.jpg foto2.jpg
```

A primeira foto de um produto sem fotos vira a capa.

## Publicar

O build não precisa de banco; a aplicação lê o banco quando está rodando.

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm build
```

```powershell
pnpm start
```

No servidor (Coolify ou outro), defina as variáveis de ambiente do cliente. A porta vem de `PORT`
(padrão 3000). O projeto ainda não tem Dockerfile.

## Novo cliente: passo a passo

1. Criar um banco PostgreSQL **vazio**.
2. Copiar `database/setup.sql`, editar a configuração inicial e rodar no banco.
3. Preparar as variáveis de ambiente a partir do `.env.example`.
4. Ajustar a loja: `pnpm store:configure loja-do-cliente.json`.
5. Conferir a `stock.unit`, cadastrar categorias, produtos e variantes e dar entrada no estoque.
6. Enviar as fotos.
7. Publicar, apontar o domínio e conferir início, listagem e produto no celular.

Não grave nada de um cliente neste repositório: o arquivo de configuração, o `.env` e a cópia
editada do SQL ficam fora dele.

## Desenvolvimento

```
apps/loja             Next.js: vitrine e comandos (store:configure, stock, product:images)
packages/core         Regras de negócio, sem banco nem rede
packages/db           Schema Drizzle, consultas, arquivos SQL e testes do banco
packages/integracoes  Serviços externos (hoje só R2)
database/setup.sql    Query única de um cliente novo
docs/                 Inventário do banco, catálogo e exemplo de configuração
```

Stack: TypeScript estrito, Next.js, Tailwind, Drizzle, PostgreSQL, Zod, Vitest e pg-boss (a fila já
é criada no banco, ainda sem uso).

Convenções: dinheiro em centavos inteiros, quantidades inteiras na unidade de estoque, preço sempre calculado
no servidor, nenhum texto de cliente no código.

### Testes

Precisam de um Postgres descartável na porta 55999 (ou defina `TEST_DATABASE_URL`). Cada arquivo de
teste cria e apaga o próprio banco.

```powershell
docker run -d --name loja-db-test -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55999:5432 postgres:17-alpine
```

```powershell
pnpm test
```

```powershell
pnpm typecheck
```

```powershell
pnpm lint
```

### Alterar o banco

1. Edite `packages/db/schema/*.ts`.
2. `pnpm db:generate` (para regras em SQL puro:
   `pnpm --filter @skale/db exec drizzle-kit generate --custom`). Não edite migrations já aplicadas
   em um cliente.
3. `pnpm db:schema` regenera `schema.sql` e `database/setup.sql`. Os testes falham se esquecer.

Em um cliente **que já existe**, não rode o `setup.sql`. Defina a `DATABASE_URL` dele no terminal e
aplique só as migrations novas:

```powershell
pnpm --filter @skale/db exec drizzle-kit migrate
```

### Origem

As regras de negócio vêm de um projeto anterior, usado só como referência de leitura (pasta
`_referencia/`, fora do git). O que foi portado está em [docs/catalogo.md](docs/catalogo.md).

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| `Defina DATABASE_URL` | Falta o `.env` na raiz ou a variável no servidor. |
| `type "user_role" already exists` ao rodar o SQL | O banco não está vazio. Use um novo. |
| Erro citando `pricing.` ou `stock.unit` | Valor inválido em `store_settings`. A mensagem diz a chave. |
| Fotos aparecem como "Sem foto" | Falta `R2_PUBLIC_URL`, ou o produto não tem fotos. |
| Produto não aparece | Precisa de categoria ativa, produto ativo e ao menos uma variante ativa. |
| Produto "Indisponível" | Sem estoque para a quantidade mínima (com `singleLot`, em um único lote). |
| `products_unit_scale_locked` | A escala não muda em produto com estoque ou pedidos. Crie outro produto. |
