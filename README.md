# E-commerce white-label

Modelo de loja virtual para reaproveitar entre clientes. O código é o mesmo para todos; cada
cliente tem **um banco** e **um deploy** próprios. Nome, cores, textos, contato e regras de preço,
quantidade e frete ficam no banco, nunca no código.

> **A unidade de venda é escolhida por cliente**: unidade, metro, quilo ou outra. Escolha antes de
> cadastrar produtos: veja [Unidade de venda](#unidade-de-venda).

> **Antes de vender de verdade**, faça uma compra real de ponta a ponta. Pagamento, frete, e-mail,
> fotos e Turnstile foram testados só com serviços simulados: veja
> [Antes do primeiro cliente](#antes-do-primeiro-cliente).

## Sumário

1. [O que o modelo faz](#o-que-o-modelo-faz)
2. [Requisitos](#requisitos)
3. [Começar na sua máquina](#começar-na-sua-máquina)
4. [Banco de dados](#banco-de-dados)
5. [Variáveis de ambiente](#variáveis-de-ambiente)
6. [Configurar a loja](#configurar-a-loja)
7. [Unidade de venda](#unidade-de-venda)
8. [Frete](#frete)
9. [Pagamento](#pagamento)
10. [E-mails](#e-mails)
11. [Painel](#painel)
12. [Produtos, fotos e estoque](#produtos-fotos-e-estoque)
13. [Páginas legais](#páginas-legais)
14. [Segurança](#segurança)
15. [Cópia do banco](#cópia-do-banco)
16. [Publicar](#publicar)
17. [Novo cliente: passo a passo](#novo-cliente-passo-a-passo)
18. [Antes do primeiro cliente](#antes-do-primeiro-cliente)
19. [Desenvolvimento](#desenvolvimento)
20. [Problemas comuns](#problemas-comuns)

## O que o modelo faz

| Área | O que há |
|---|---|
| Vitrine | Início, listagem com filtros e busca, página do produto |
| Carrinho | Visitante, sem cadastro; preço sempre calculado no servidor; cupons |
| Checkout | CEP (ViaCEP), frete (Melhor Envio ou tabela própria), retirada, frete grátis |
| Pagamento | Mercado Pago: PIX e cartão, com confirmação por webhook |
| Pedido | Página de acompanhamento, rastreio, e-mails automáticos e lembrete de pagamento |
| Estoque | Por lotes, com reserva no checkout e baixa no pagamento, sem saldo negativo |
| Painel | Pedidos, produtos, fotos, estoque, categorias, cupons, configurações e equipe |
| Legal | Privacidade, termos e trocas, com a identificação da loja no rodapé |
| Operação | Cópia do banco, limite de tentativas, Turnstile, Dockerfile |

Não há conta de cliente, boleto, favoritos na tela, relatórios nem importação por planilha. A lista
completa está em [docs/portado.md](docs/portado.md).

## Requisitos

- [Node.js](https://nodejs.org) 22 ou mais novo
- [pnpm](https://pnpm.io) 10 (`corepack enable` já o disponibiliza)
- PostgreSQL (testado na versão 17)
- Docker, opcional: para um banco local e para os testes
- `pg_dump` no servidor, para a cópia do banco
- Contas, conforme o cliente usar: Mercado Pago, Cloudflare (R2 e Turnstile), Melhor Envio, um
  servidor de e-mail (SMTP)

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

**5. Criar o primeiro usuário do painel**

```powershell
pnpm admin criar voce@exemplo.com "Seu Nome"
```

O comando mostra uma senha provisória, uma única vez.

**6. Rodar**

```powershell
pnpm dev
```

Abra o endereço que aparecer no terminal (normalmente `http://localhost:3000`) e entre em
`/entrar`. A loja nasce vazia, com o nome "Minha Loja".

## Banco de dados

### A query única: [database/setup.sql](database/setup.sql)

Um só arquivo configura o banco de uma loja nova: tabelas, índices, regras de estoque, fila de
avisos e a configuração inicial. Ele roda dentro de uma transação: ou aplica tudo, ou nada.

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

A lista de tabelas está em [docs/inventario-tabelas.md](docs/inventario-tabelas.md).

## Variáveis de ambiente

O `.env` fica na raiz e **nunca** vai para o git. Cada integração fica desligada enquanto suas
variáveis estiverem vazias.

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Banco do cliente. **Obrigatória** |
| `STORE_NAME`, `STORE_DOMAIN` | Reserva, se o banco não definir nome e domínio |
| `MERCADOPAGO_ACCESS_TOKEN` | Cobrar. Sem ela o checkout fecha o pedido, mas não há como pagar |
| `MERCADOPAGO_PUBLIC_KEY` | Formulário de cartão |
| `MERCADOPAGO_WEBHOOK_SECRET` | Conferir os avisos de pagamento |
| `MERCADOPAGO_WEBHOOK_URL` | Só se o endereço não for `https://<domínio>/api/webhooks/mercado-pago` |
| `MERCADOPAGO_BASE_URL` | Deixe vazia. Serve para testar contra um servidor simulado |
| `MELHORENVIO_TOKEN`, `MELHORENVIO_BASE_URL` | Cotação de frete |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | E-mails do pedido |
| `SMTP_ALLOW_PLAINTEXT` | Deixe vazia. `true` permite enviar sem criptografia (só em teste local) |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL` | Fotos |
| `R2_BACKUP_BUCKET`, `PG_DUMP` | Cópia do banco (bucket **privado**) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | Verificação no checkout e no login |
| `GA4_API_SECRET` | [Registrar a compra paga](#cookies-e-medição) no Google Analytics |
| `TRUSTED_PROXIES` | Quantos proxies há na frente do app (padrão 1; com Cloudflare, 2) |
| `CREDENTIALS_KEY` | Cifra o segredo do segundo fator. Trocar a chave desliga quem já usa |

## Configurar a loja

Tudo fica na tabela `store_settings`. Uma mudança feita direto no banco aparece em até 1 minuto;
pelo painel, na hora.

| Chave | O que faz | Sem a chave |
|---|---|---|
| `store.name`, `store.domain` | Nome e domínio (usado nos e-mails e no webhook) | `STORE_NAME`/`STORE_DOMAIN`; nome "Loja" |
| `store.logo_url` | Caminho do site (`/logo.png`) ou URL `https` | Mostra o nome |
| `store.footer_text`, `shipping.policy_text` | Textos do rodapé e de entrega | Ocultos |
| `contact.email`, `contact.phone`, `contact.whatsapp`, `contact.address` | Contato | Ocultos |
| `theme.colors` | Cores em hexadecimal: `primary`, `primaryForeground`, `background`, `foreground`, `muted`, `mutedForeground`, `border` | Tema neutro |
| `pricing.pix_discount_bps` | Desconto no PIX (100 = 1%) | 0 |
| `pricing.card_surcharge_bps` | Acréscimo no cartão (100 = 1%) | 0 |
| `stock.unit` | [Unidade de venda](#unidade-de-venda) dos produtos novos | Por unidade |
| `legal.name`, `legal.document` | Razão social e CNPJ ou CPF ([Páginas legais](#páginas-legais)) | Rodapé sem identificação: **não venda assim** |
| `legal.privacy_text`, `legal.terms_text`, `legal.returns_text` | Texto próprio das páginas legais | Modelo do sistema |
| `shipping.config` | [Frete](#frete) | Não há entrega: o checkout não fecha |
| `analytics.ga4_id`, `analytics.meta_pixel_id` | [Google Analytics e Meta Pixel](#cookies-e-medição) | Desligados, sem aviso de cookies |
| `checkout.reservation_ttl_minutes` | Validade da reserva de estoque | 30 |
| `checkout.cancel_unpaid_after_hours` | [Cancelar pedido sem pagamento](#pagamento) após estas horas (0 = nunca) | 24 |
| `pricing.interest_free_installments`, `pricing.min_installment_cents` | "Em até Nx sem juros" no produto. Só informe o que a conta do Mercado Pago assume | Não mostra |
| `store.favicon_url` | Ícone da aba | Sem ícone |
| `home.banners`, `home.showcases` | Vitrine (editável em **Painel → Vitrine**) | Sem banners; 3 destaques |
| `checkout.hold_limits` | [Limites de quem não pagou](#limites-de-quem-não-pagou) | 3 abertos, 10 por dia, sem teto de valor |

O dono da loja edita nome, textos, contato, taxas, reserva e frete em **Painel → Configurações**.
Domínio, logo, cores e unidade ficam com quem administra o sistema:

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
inválidos são ignorados, com aviso no log. Regra de preço, unidade, frete ou reserva inválida gera
erro na loja, para ela nunca usar um número que ninguém escolheu.

### Preço

O total é: produtos, menos o cupom, menos o desconto do PIX (ou mais o acréscimo do cartão), mais o
frete. O frete não recebe desconto nem acréscimo. Um produto pode ter o próprio desconto no PIX.

### Limites de quem não pagou

Impedem que um visitante segure o estoque sem pagar. Valem por e-mail e por endereço de rede:

```sql
INSERT INTO store_settings (key, value) VALUES
  ('checkout.hold_limits', '{"openOrders":3,"dailyCheckouts":10,"openCents":null}')
ON CONFLICT (key) DO UPDATE SET value = excluded.value;
```

| Campo | O que limita |
|---|---|
| `openOrders` | Pedidos aguardando pagamento com estoque reservado |
| `dailyCheckouts` | Fechamentos (inclusive refazer o mesmo pedido) em 24 horas |
| `openCents` | Valor total aguardando pagamento, em centavos; `null` = sem teto. Um pedido acima do teto é recusado |

Compradores atrás do mesmo endereço (empresa, operadora de celular) dividem o limite: aumente se
necessário. Em loja publicada, ligue também o Turnstile.

**Cupom:** um pedido aberto já ocupa um uso enquanto o estoque estiver reservado ou houver cobrança
em andamento. O cupom é conferido de novo na hora de cobrar.

## Cookies e medição

Sem nenhum identificador, a loja usa só cookies necessários e não mostra aviso. Para ligar, preencha
em **Painel → Configurações**:

| Campo | Onde pegar |
|---|---|
| `analytics.ga4_id` (`G-...`) | Google Analytics → Administrador → Fluxos de dados → Web |
| `analytics.meta_pixel_id` (números) | Gerenciador de Eventos da Meta |

Como funciona:

- Nada é carregado antes de o visitante aceitar. Ele pode recusar, escolher por categoria e mudar
  depois em **Preferências de cookies**, no rodapé.
- As páginas do pedido, do painel e do login **nunca são medidas**: o endereço do pedido dá acesso a
  ele.
- Eventos: página vista, produto visto, item no carrinho e início do checkout.
- **Compra paga:** enviada ao Google pelo servidor, com `GA4_API_SECRET` (no mesmo fluxo de dados,
  em "Chaves secretas da API do Measurement Protocol"), só de quem aceitou a análise. O Meta ainda
  não recebe a compra.
- No Google Analytics, em **Medição otimizada**, desligue "Mudanças de página com base em eventos do
  histórico do navegador": a loja já envia cada página, e ligado ela conta duas vezes.
- Se a loja usa texto próprio de privacidade (`legal.privacy_text`), acrescente nele os cookies e
  esses serviços.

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

Cada produto **copia** esse padrão quando é criado. Mudar `stock.unit` depois não altera os
produtos já cadastrados, e a **escala** de um produto não muda depois que ele tem estoque ou
pedidos.

## Frete

A chave `shipping.config` (editável no painel):

```json
{
  "originZip": "00000000",
  "services": ["1", "2"],
  "pickup": { "name": "Retirada na loja", "description": "Combinar horário" },
  "freeAboveCents": null,
  "table": [
    {
      "id": "economico",
      "name": "Econômico",
      "zipFrom": "00000000",
      "zipTo": "99999999",
      "days": "5 a 10 dias úteis",
      "bands": [{ "maxGrams": 1000, "cents": 2500 }, { "maxGrams": 30000, "cents": 6000 }]
    }
  ]
}
```

- **Melhor Envio:** usado quando há `MELHORENVIO_TOKEN` e `originZip`. `services` são os ids (1 =
  PAC, 2 = SEDEX).
- **Tabela:** usada quando o Melhor Envio falha ou não está configurado. Para cada `id`, vale a
  primeira linha cuja faixa de CEP e peso sirvam. O peso considerado é o maior entre o real e o
  cubado.
- **`pickup`:** `null` desliga a retirada. **`freeAboveCents`:** frete grátis a partir do subtotal.

O pacote é calculado pelos dados de frete de cada produto (peso e altura somados pela quantidade).

### Transportadoras

Em **Painel → Transportadoras** (administradores) marque os serviços do Melhor Envio que a loja
oferece: Correios, Jadlog, Azul, LATAM, Loggi e outros. A lista vem do Melhor Envio. Azul, LATAM e
Buslog pedem a agência de postagem para a etiqueta, que a loja ainda não envia: gere pelo site deles.

## Pagamento

1. No painel do Mercado Pago do cliente, pegue o **Access Token** e a **Public Key**.
2. Em Webhooks, cadastre `https://<domínio>/api/webhooks/mercado-pago`, evento **Pagamentos**, e
   copie a chave secreta para `MERCADOPAGO_WEBHOOK_SECRET`. Ela precisa ser da **mesma aplicação e
   ambiente** do token.
3. Preencha `store.domain`.

Como funciona:

- O PIX é gerado ao fechar o pedido; o cartão usa o formulário do próprio Mercado Pago, e a loja
  nunca vê os dados do cartão.
- Um aviso só é aceito com assinatura válida. O status vem sempre de uma consulta à API.
- Se o aviso não chegar, a página do pedido consulta o status sozinha enquanto estiver aberta.
- Pagamento recusado não cancela o pedido: o cliente pode tentar de novo.
- Aviso atrasado não desfaz um pedido pago.
- Casos que pedem atenção (pago sem estoque, valor diferente, pago depois de cancelado, estorno)
  aparecem no painel, no resumo e no histórico do pedido.
- Um estorno só cancela o pedido pago se nenhuma outra cobrança aprovada cobrir o total.
- **Cancelar no painel não devolve o dinheiro.** O reembolso é feito no Mercado Pago.
- Pedido sem pagamento é **cancelado sozinho** depois de `checkout.cancel_unpaid_after_hours` (24
  horas; 0 desliga; também no painel), contadas do último fechamento. Antes, a loja consulta o
  Mercado Pago: quem pagou, está com o pagamento em análise ou acabou de gerar uma cobrança não é
  cancelado. Sem resposta do Mercado Pago, o pedido espera a próxima rodada (a cada minuto).
- Ao cancelar um pedido (sozinho, no painel ou por estorno), as cobranças em aberto são canceladas no
  Mercado Pago pela fila, que tenta de novo se falhar.

## E-mails

Com as variáveis `SMTP_*`, o cliente recebe um e-mail quando o pedido é criado, entra em análise, é
pago, enviado, entregue ou cancelado, e um lembrete 30 minutos depois se ainda não pagou. Reabrir e
fechar de novo o mesmo pedido não repete o aviso nem o lembrete. Fora da porta 465, o servidor
precisa oferecer STARTTLS. Se o
servidor de e-mail falhar, a fila tenta de novo. O link de acompanhamento só aparece com
`store.domain` preenchido.

## Conta do cliente

Opcional para quem compra. Só aparece quando a loja tem **servidor de e-mail** (`SMTP_*`) e
**`store.domain`**, porque a senha é criada por um link enviado ao cliente.

| Tela | O que faz |
|---|---|
| `/conta/cadastro` | Pede nome e e-mail e envia o link para criar a senha (confirma o e-mail junto) |
| `/conta/entrar` | Login do cliente (separado do da equipe) |
| `/conta/recuperar` | Envia o link para trocar a senha |
| `/conta` | Pedidos feitos com o e-mail da conta e endereços salvos |
| `/conta/desejos` | Lista de desejos (até 100 produtos), salva pelo botão na página do produto |

O link vale 2 horas, uma vez, com até 3 e-mails por hora por endereço. As telas respondem igual
exista ou não a conta. Com a conta aberta, o checkout vem preenchido e guarda até 5 endereços. Ainda
não há como o cliente excluir a conta sozinho: atenda o pedido direto no banco.

## Vitrine e buscadores

- **Busca:** por nome, marca, descrição, categoria e código, sem acentos e tolerando erro de digitação,
  com sugestões no topo. Usa a extensão `pg_trgm` do PostgreSQL (criada pela migration).
- **Google:** com `store.domain` preenchido há `/sitemap.xml`, `/robots.txt`, endereço canônico e dados
  de produto. Cadastre o site no Google Search Console e envie o mapa.
- **Avise-me:** aparece no produto esgotado quando há `SMTP_*` e domínio. O aviso é enviado uma vez.
- **Frete:** pode ser calculado na página do produto e no carrinho. O botão do WhatsApp aparece
  quando `contact.whatsapp` tem um número válido.

## Pós-venda

- **Envio:** com `MELHORENVIO_TOKEN` e o remetente preenchido, o pedido pago vai para o **carrinho** do
  Melhor Envio. Você paga e imprime a etiqueta no site deles. A loja consulta o rastreio a cada 15
  minutos e marca enviado e entregue. Sem a chave da nota fiscal, o envio vai como declaração de
  conteúdo, que não substitui a nota de uma venda. Latam, Azul e Buslog pedem a agência de postagem,
  que a loja ainda não envia.
- **Reembolso:** só administradores, na tela do pedido, total ou parcial.
- **Trocas e devoluções:** o cliente pede pelo link do pedido, depois do envio, até 90 dias após a
  entrega. A loja responde em **Painel → Trocas**, e o cliente recebe e-mail.
- **Avaliações:** só de pedidos entregues, publicadas depois de aprovadas em **Painel → Avaliações**.
- **Achar meu pedido** (`/meu-pedido`): reenvia os links ao e-mail da compra. Precisa de SMTP e domínio.

Remetente (`shipping.sender`):

```json
{ "name": "Loja", "document": "CNPJ ou CPF", "stateRegister": "ISENTO", "phone": "11988887777",
  "email": "loja@exemplo.com", "address": "Rua", "number": "1", "district": "Centro",
  "city": "São Paulo", "state": "SP", "zipCode": "01001000" }
```

## Gestão

- **Relatórios** (administradores): vendas por período e por dia, ticket médio, mais vendidos, forma de
  pagamento e estoque baixo (limite em Configurações). Não descontam taxas do Mercado Pago.
- **Planilhas:** baixa e importa produtos em CSV (abre no Excel). A importação confere antes, é tudo ou
  nada, atualiza pelo SKU e só soma estoque pela coluna `entrada_estoque`. Pedidos saem só para
  administradores e cada download fica registrado.
- **Segundo fator:** cada pessoa da equipe liga em **Segundo fator**, com um aplicativo autenticador.
  Precisa de `CREDENTIALS_KEY` no servidor (32 bytes em base64). Perdeu o celular e os códigos de
  recuperação? `pnpm admin senha email@exemplo.com` redefine a senha e desliga o segundo fator.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Painel

Em `/admin` (login em `/entrar`).

| Perfil | Acessa |
|---|---|
| Administrador | Tudo |
| Equipe | Só o que receber: produtos e estoque, pedidos, cupons |

```powershell
pnpm admin criar email@exemplo.com "Nome"
```

```powershell
pnpm admin senha email@exemplo.com
```

`--plataforma` no comando `criar` cria uma conta que o dono da loja não consegue alterar pela tela
de equipe. Senhas provisórias precisam ser trocadas no primeiro acesso. Cinco erros seguidos
vindos do mesmo endereço bloqueiam aquele endereço na conta por 15 minutos; 50 erros somando todos os
endereços bloqueiam a conta. A tela responde o mesmo que para senha errada. `pnpm admin senha`
libera na hora. A sessão dura 12 horas.

## Produtos, fotos e estoque

Pelo painel: crie a categoria, depois o produto (com a unidade, o SKU e os dados de frete). Na
página do produto, inclua variantes (`Cor: Azul`), dê entrada no estoque e envie fotos.

O estoque fica em **lotes**. O saldo é a soma do histórico, que nunca é editado: erros se corrigem
com um novo lançamento. Com `singleLot`, é usado o menor lote que comporta o item; sem ele, o mais
antigo primeiro.

Pelo terminal (quantidades na unidade de venda):

| Comando | Para quê |
|---|---|
| `pnpm stock entrada SKU QTD [--codigo C] [--lote L] [--local P] [--motivo M]` | Entrada de um lote novo |
| `pnpm stock listar [SKU]` | Saldo, reservado e disponível por lote |
| `pnpm stock perda CODIGO QTD --motivo "..."` | Avaria ou extravio |
| `pnpm stock ajuste CODIGO +QTD --motivo "..."` | Correção de contagem; para diminuir, `-QTD` |
| `pnpm stock bloquear CODIGO` e `pnpm stock liberar CODIGO` | Tira ou devolve um lote à venda |
| `pnpm product:images slug-do-produto foto1.jpg foto2.jpg` | Enviar várias fotos |

Fotos: crie um bucket no R2 com endereço público e preencha as variáveis `R2_*`. Aceita JPEG, PNG e
WebP até 10 MB. A primeira foto vira a capa.

<details>
<summary>Cadastrar um produto por SQL (para cargas em massa)</summary>

Preços em centavos. Todo produto precisa de categoria e de ao menos uma variante.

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

INSERT INTO product_variants (product_id, sku)
SELECT id, 'EXEMPLO-1' FROM products WHERE slug = 'produto-exemplo';

COMMIT;
```

</details>

## Páginas legais

`/privacidade`, `/termos` e `/trocas-e-devolucoes`, com links no rodapé e no checkout. Os modelos
são montados com os dados da loja. Preencha em **Painel → Configurações**:

- razão social (ou nome completo) e CNPJ ou CPF;
- endereço e e-mail de contato.

O Decreto 7.962/2013 exige que a loja se identifique; o painel avisa enquanto faltar algo.

> Os modelos descrevem o que este sistema faz e as regras gerais do Código de Defesa do Consumidor
> e da LGPD. **Não são parecer jurídico.** Peça a revisão de um advogado, principalmente se o
> produto for personalizado, perecível ou sujeito a regra própria.

Para trocar um texto, preencha o campo correspondente: texto simples, em que uma linha começando
com `## ` vira título. Se você adicionar um serviço que receba dados dos clientes (análise de
audiência, publicidade, outro meio de pagamento), atualize a política; cookies não necessários
passam a exigir consentimento.

## Segurança

- Senhas com scrypt; sessões guardadas só como hash, em cookie `httpOnly`.
- Limite de tentativas por visitante no login, cupom, frete, pedido e cartão. O limite é por
  processo: com mais de uma réplica, vale por réplica.
- `TRUSTED_PROXIES` errado faz o limite valer para o IP errado (todos juntos, ou falsificável).
- Turnstile no login e no checkout quando as duas chaves estão preenchidas.
- O endereço da página do pedido (`/pedido/...`) é a chave de acesso: quem tem o link vê o pedido.
- Use sempre HTTPS em produção.

## Cópia do banco

```powershell
pnpm backup
```

Roda o `pg_dump`, grava em `backups/` e, com `R2_BACKUP_BUCKET`, envia para o R2. Use um bucket
**privado**, diferente do das fotos (o comando recusa o mesmo). Agende uma vez por dia no servidor e
defina por quanto tempo guardar as cópias; o comando não apaga as antigas.

Para restaurar em um banco vazio:

```powershell
pg_restore --exit-on-error --no-owner -d "$env:RESTORE_DATABASE_URL" backups/arquivo.dump
```

Teste uma restauração antes de confiar na cópia.

## Publicar

O build não precisa de banco; a aplicação lê o banco quando está rodando. A mesma imagem serve
para todos os clientes.

### Com Docker (Coolify)

No Coolify, crie a aplicação a partir do repositório, com o tipo **Dockerfile**, porta **3000** e
as variáveis de ambiente do cliente. Aponte o domínio e ative o HTTPS. A verificação de saúde já
está na imagem (`/api/health`).

Para testar na sua máquina (a `DATABASE_URL` do arquivo precisa ser alcançável de dentro do
contêiner; um banco local fica em `host.docker.internal`, não em `127.0.0.1`):

```powershell
docker build -t loja .
```

```powershell
docker run --rm -p 3000:3000 --env-file cliente.env loja
```

Os comandos rodam dentro do contêiner, pelo terminal do Coolify ou com `docker exec`, a partir de
`/app`:

```sh
cd /app && pnpm admin criar dono@exemplo.com "Nome"
```

A cópia diária é uma tarefa agendada no Coolify com `cd /app && pnpm backup`. Use
`R2_BACKUP_BUCKET`: arquivos gravados dentro do contêiner somem a cada publicação.

O `pg_dump` da imagem é o da versão 17. Para um servidor mais novo:
`docker build --build-arg PG_MAJOR=18 -t loja .`

### Sem Docker

```powershell
pnpm install --frozen-lockfile
```

```powershell
pnpm build
```

```powershell
pnpm start
```

Defina as variáveis de ambiente do cliente. A porta vem de `PORT` (padrão 3000). Com ou sem
Docker, rode **um processo por loja**: ele também envia os e-mails e libera reservas vencidas.

## Novo cliente: passo a passo

1. Criar um banco PostgreSQL **vazio**.
2. Copiar `database/setup.sql`, editar a configuração inicial e rodar no banco.
3. Preparar as variáveis de ambiente a partir do `.env.example`.
4. `pnpm admin criar ...` para o dono da loja.
5. `pnpm store:configure loja-do-cliente.json` (nome, domínio, cores, unidade, frete, razão social
   e CNPJ ou CPF). Conferir as páginas legais com um advogado.
6. Cadastrar categorias, produtos, estoque e fotos pelo painel.
7. Publicar, apontar o domínio e cadastrar o webhook no Mercado Pago.
8. Agendar a cópia do banco.
9. Fazer uma compra real com PIX e outra com cartão, e conferir tudo no celular.

Não grave nada de um cliente neste repositório: o arquivo de configuração, o `.env` e a cópia
editada do SQL ficam fora dele.

## Antes do primeiro cliente

Estes pontos só podem ser conferidos com contas reais:

- [ ] Compra real com **PIX**: QR Code, pagamento e pedido virando "Pago" sozinho.
- [ ] Compra real com **cartão** (o formulário do Mercado Pago não foi testado).
- [ ] Webhook aceito, sem "assinatura inválida" no log.
- [ ] Cotação real no **Melhor Envio**.
- [ ] E-mail chegando (e fora do spam).
- [ ] Envio de foto para o **R2** e foto aparecendo na loja.
- [ ] **Turnstile** no login e no checkout.
- [ ] **Imagem Docker** construída e a loja respondendo em `/api/health` no servidor.
- [ ] Razão social, CNPJ, endereço e e-mail no rodapé; páginas legais revisadas.
- [ ] Cópia do banco enviada e **restaurada**.

## Desenvolvimento

```
apps/loja             Next.js: vitrine, painel, webhook e comandos
packages/core         Regras de negócio, sem banco nem rede
packages/db           Schema Drizzle, operações no banco, arquivos SQL e fila
packages/integracoes  Mercado Pago, Melhor Envio, ViaCEP, R2, e-mail, Turnstile
database/setup.sql    Query única de um cliente novo
docs/                 Inventário do banco, o que foi portado e exemplo de configuração
```

Stack: TypeScript estrito, Next.js, Tailwind, Drizzle, PostgreSQL, Zod, pg-boss e Vitest.

Convenções: dinheiro em centavos inteiros, quantidades inteiras na unidade de estoque, preço sempre
calculado no servidor, nenhum texto de cliente no código.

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
`_referencia/`, fora do git).

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| `Defina DATABASE_URL` | Falta o `.env` na raiz ou a variável no servidor. |
| `type "user_role" already exists` ao rodar o SQL | O banco não está vazio. Use um novo. |
| Erro citando `pricing.`, `stock.unit` ou `shipping.config` | Valor inválido em `store_settings`. A mensagem diz a chave. |
| "Não há entrega disponível para este CEP" | Falta `shipping.config`, ou o CEP e o peso não cabem na tabela e o Melhor Envio não respondeu. |
| Pedido pago continua "Aguardando pagamento" | Webhook não cadastrado ou segredo errado. Procure "assinatura inválida" no log. |
| "O pagamento on-line não está disponível" | Falta `MERCADOPAGO_ACCESS_TOKEN`. |
| E-mails não chegam | Faltam `SMTP_HOST` e `SMTP_FROM`, ou o servidor recusou (veja o log). |
| Fotos aparecem como "Sem foto" | Falta `R2_PUBLIC_URL`, ou o produto não tem fotos. |
| Produto não aparece | Precisa de categoria ativa, produto ativo e ao menos uma variante ativa. |
| Produto "Indisponível" | Sem estoque para a quantidade mínima (com `singleLot`, em um único lote). |
| `products_unit_scale_locked` | A escala não muda em produto com estoque ou pedidos. Crie outro produto. |
