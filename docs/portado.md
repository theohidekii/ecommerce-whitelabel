# Carrinho em diante: o que mudou e o que ficou de fora

Referência: jfxtech, commit `41f8e16`. O catálogo está em [catalogo.md](catalogo.md).

## Mudou em relação ao jfxtech

| Assunto | jfxtech | Aqui | Por quê |
|---|---|---|---|
| Estoque | Nunca era baixado | Reserva no checkout, baixa no pagamento, devolução no cancelamento | Correção. |
| Limite por item | 10 unidades | Estoque, mínimo e passo do produto | O guia pede. |
| Preço PIX e cartão | Preço cadastrado = PIX; acréscimo fixo no cartão | Desconto e acréscimo configuráveis, zerados por padrão | Cada loja decide. |
| Cupom | Um uso por conta | Um uso por conta ou por e-mail de pedido pago | A compra é de visitante. |
| Contagem do cupom | No pagamento aprovado | No pagamento; pedido aberto já ocupa o uso | Pedidos abertos juntos passavam do limite. |
| Pagamento recusado | Cancelava o pedido | Pedido continua aberto | O cliente pode tentar de novo. |
| Webhook | Aplicava qualquer status | Só avança; confere o valor; registra casos estranhos | Um aviso atrasado regredia pedido pago. |
| Assinatura do webhook | Falhava em produção | Valida pelo `data.id` do endereço e pede só o formato assinado (`source_news=webhooks`) | **Provável** causa; confirmar com pagamento real. |
| Frete | Origem, tabela e retirada fixas no código | Tudo em `shipping.config` | Nenhum dado de cliente no código. |
| Avisos | n8n (WhatsApp) e e-mail | Só e-mail da própria loja, por fila | Decisão: não depender do n8n. |
| Páginas de suporte | Textos fixos da loja anterior | Privacidade, termos e trocas montados com os dados da loja | Nenhum texto de cliente no código. |
| Painel | Um perfil admin e permissões | Administrador, ou equipe com permissões por área | |

## Não portado, e por quê

| Item | Motivo |
|---|---|
| Conta do cliente (cadastro, login, histórico, endereços salvos) | O guia pede compra de visitante; o acompanhamento é pelo link do pedido. |
| Conta automática com senha por e-mail para quem comprava como visitante | Sem conta de cliente; enviar senha por e-mail é inseguro. |
| "Esqueci minha senha" por e-mail | O painel e o terminal geram senha provisória. |
| Favoritos | Exigem conta (a tabela existe). |
| Boleto | PIX e cartão cobrem o pedido do guia. |
| Aviso por WhatsApp | Dependia do n8n. Precisa de um provedor de WhatsApp. |
| Reembolso pela loja | Feito no painel do Mercado Pago. |
| Cancelamento automático de pedidos antigos sem pagamento | Não definido no guia. |
| Cupom restrito a um cliente, pela tela | Exige conta de cliente (o banco aceita). |
| Cadastro de combinações de variantes em lote, ações em massa | Uma variante por vez basta para começar. |
| Blog, exportação XLSX/PDF, analytics, simulador de promoção, custos | Fora do escopo ou depois do lançamento (linha de corte). |
| Sorteios, afiliados, portal de parceiros, fornecedores | Fora do escopo. |
| Importação do catálogo por planilha | Passo do processo de cliente novo ainda não feito. |

## Não testado com serviços reais

Mercado Pago (PIX, cartão, webhook), Melhor Envio, SMTP, R2 e Turnstile foram testados com
respostas simuladas. O ViaCEP foi consultado de verdade. Os endereços e formatos das APIs seguem a
referência e a documentação conhecida; confirme com as contas do cliente.
