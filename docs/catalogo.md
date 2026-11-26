# Catálogo (guia, seção 5.1)

Referência: `Produto`, `Categoria`, `ProdutoImagem`, `ProdutoVariante`, `SiteController` e
`AdminController` do jfxtech.

## Portado

- Listagem (`/produtos`): categorias (uma ou várias), busca por nome, faixa de preço, promoção,
  disponíveis, destaques, ordenação e 12 por página.
- Início: destaques; sem nenhum, os mais novos.
- Página do produto (`/produto/[slug]`): fotos, variantes, preço por unidade de venda, disponibilidade,
  quantidade mínima, ficha técnica, descrição e produtos da mesma categoria.
- Variante herda preço, descrição e especificações do produto quando não tem os próprios.
- Imagens no R2: envio, ordem, capa e remoção (`packages/db/src/catalog.ts`).

## Mudou em relação ao jfxtech

| jfxtech | Aqui | Por quê |
|---|---|---|
| Filtro e ordem pelo preço do produto | Menor preço entre as variantes ativas | O cliente vê o preço que pode pagar. |
| "Em estoque" = `estoque > 0` | Há estoque para a quantidade mínima (com lote único, em um só lote) | Estoque é por lote, em qualquer unidade. |
| Promoção = marcador + percentual | Há preço "de" maior que o atual | Um dado só. |
| Busca sensível a acento | "algodao" acha "Algodão"; `%` e `_` são texto comum | Correção. |
| Produto ativo sempre aparece | Precisa de categoria ativa e variante ativa | Senão não dá para comprar. |
| Descrição em HTML | Texto puro | HTML do banco não é interpretado. |

## Não portado, e por quê

| Item | Motivo |
|---|---|
| Cadastro de produtos, categorias, opções e variantes; geração de combinações; slug automático; ações em massa | Painel (Dias 10–11), que depende de login. |
| Tela de envio e reordenação de imagens; substituir e baixar imagem | Idem. Por enquanto há `pnpm product:images`; a reordenação está pronta no banco, sem tela. |
| Ligar foto a uma variante pela interface | Idem. A vitrine já respeita a ligação quando existe no banco. |
| Busca rápida (sugestões enquanto digita) | A busca da listagem cobre o uso; avaliar depois. |
| Favoritos | Exige login; prioridade 3 na linha de corte. |
| Adicionar ao carrinho | Dia 6. |
| Preço no PIX ou no cartão na vitrine | O cálculo entra no Dia 6. |
| Custo, margem, fornecedores, "em breve", "exclusivo", marketing fixo da loja anterior | Fora do escopo. |
| Importação do catálogo por planilha | Não faz parte da seção 5.1; está no processo de cliente novo (seção 8). |

## Testes

Do jfxtech, valem para o catálogo a herança de preço, descrição e especificações da variante
(`ProdutoVarianteTest`). Os demais casos desse arquivo e de `AdminProductCrudTest` são do painel;
`CarrinhoVarianteTest` entra no Dia 6.
