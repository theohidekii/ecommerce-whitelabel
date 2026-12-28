/**
 * Páginas legais. Os modelos descrevem o que ESTE sistema faz; ao mudar o que é
 * coletado ou compartilhado, atualize o texto. Não substituem revisão jurídica:
 * cada loja pode trocar o texto inteiro em `legal.*_text`.
 */
import { consentCategories } from "./analytics";
import { formatDocument, normalizeDocument } from "./documents";
import type { StoreConfig } from "./store-config";

export type LegalKind = "privacy" | "terms" | "returns";

export const legalPages: Record<LegalKind, { path: string; title: string }> = {
  privacy: { path: "/privacidade", title: "Política de privacidade" },
  terms: { path: "/termos", title: "Termos de compra" },
  returns: { path: "/trocas-e-devolucoes", title: "Trocas e devoluções" },
};

export type LegalSection = { heading: string | null; paragraphs: string[] };

/** Texto simples: linhas com "## " viram títulos; linha em branco separa parágrafos. */
export function parseLegalText(text: string): LegalSection[] {
  const sections: LegalSection[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length === 0) return;
    if (sections.length === 0) sections.push({ heading: null, paragraphs: [] });
    sections.at(-1)!.paragraphs.push(paragraph.join("\n"));
    paragraph = [];
  };
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (line.startsWith("## ")) {
      flush();
      sections.push({ heading: line.slice(3).trim(), paragraphs: [] });
    } else if (line.trim() === "") flush();
    else paragraph.push(line.trim());
  }
  flush();
  return sections;
}

const documentLabel = (document: string) =>
  `${normalizeDocument(document).length === 11 ? "CPF" : "CNPJ"} ${formatDocument(document)}`;

/** "Razão social · CNPJ ..." para o rodapé, ou nulo. */
export function legalIdentification({ legal }: Pick<StoreConfig, "legal">): string | null {
  const parts = [legal.name, legal.document && documentLabel(legal.document)].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** O que o comércio eletrônico precisa mostrar (Decreto 7.962/2013) e ainda não foi preenchido. */
export function missingLegalData({ legal, contact }: Pick<StoreConfig, "legal" | "contact">): string[] {
  return [
    !legal.name && "razão social ou nome completo",
    !legal.document && "CNPJ ou CPF",
    !contact.address && "endereço",
    !contact.email && "e-mail de contato",
  ].filter((item): item is string => typeof item === "string");
}

function supplier(store: StoreConfig) {
  const { name, contact } = store;
  const identification = legalIdentification(store);
  return [
    `${name}${identification ? ` (${identification})` : ""}.`,
    contact.address && `Endereço: ${contact.address}.`,
    contact.email && `E-mail: ${contact.email}.`,
    contact.phone && `Telefone: ${contact.phone}.`,
    contact.whatsapp && `WhatsApp: ${contact.whatsapp}.`,
  ]
    .filter(Boolean)
    .join("\n");
}

const reach = ({ contact }: StoreConfig) =>
  contact.email ? `pelo e-mail ${contact.email}` : "pelos canais de contato informados nesta loja";

const section = (heading: string, ...paragraphs: string[]): LegalSection => ({ heading, paragraphs });

const necessaryCookies =
  "um para lembrar o seu carrinho e um para manter a sessão de quem entra na própria conta ou no painel da equipe. Os serviços de pagamento e de verificação contra robôs podem usar os próprios cookies para funcionar.";

function cookieSection({ analytics }: StoreConfig) {
  const categories = consentCategories(analytics);
  if (categories.length === 0) {
    return section(
      "Cookies",
      `Usamos apenas cookies necessários: ${necessaryCookies} Não usamos cookies de publicidade nem de análise de audiência.`,
    );
  }
  return section(
    "Cookies",
    `Cookies necessários: ${necessaryCookies} Há também um que guarda a sua escolha sobre cookies.`,
    ...(analytics.ga4Id
      ? [
          "Análise de audiência (só se você aceitar): o Google Analytics registra as páginas visitadas, os produtos vistos, o carrinho e a compra, com um identificador do seu navegador e informações do aparelho.",
        ]
      : []),
    ...(analytics.metaPixelId
      ? [
          "Publicidade (só se você aceitar): o Pixel da Meta (Facebook e Instagram) registra páginas, produtos e carrinho para medir anúncios e mostrar ofertas.",
        ]
      : []),
    'Você pode mudar ou retirar a escolha quando quiser, em "Preferências de cookies", no rodapé.',
  );
}

function sharing({ analytics }: StoreConfig) {
  const measured = [
    analytics.ga4Id && "Google (análise de audiência)",
    analytics.metaPixelId && "Meta (publicidade)",
  ].filter(Boolean);
  return [
    "Com quem participa da compra: Mercado Pago (pagamento); transportadoras e Melhor Envio (frete e entrega); ViaCEP (consulta do CEP); Cloudflare (hospedagem de imagens, cópias de segurança e verificação contra robôs); provedores de e-mail e de hospedagem; e autoridades, quando a lei exigir.",
    ...(measured.length > 0 ? [`Com o seu consentimento, também com ${measured.join(" e ")}.`] : []),
    "Alguns desses serviços podem processar dados fora do Brasil.",
  ];
}

const templates: Record<LegalKind, (store: StoreConfig) => LegalSection[]> = {
  privacy: (store) => [
    section("Quem trata os seus dados", supplier(store), `Para falar sobre dados pessoais, escreva ${reach(store)}.`),
    section(
      "Quais dados coletamos",
      "Na compra: nome, e-mail, telefone, CPF e endereço de entrega, além dos itens e valores do pedido.",
      "Se você criar uma conta (é opcional): nome, e-mail, a senha (guardada apenas de forma cifrada e irreversível) e os endereços usados e os produtos salvos na lista de desejos, que você pode apagar na própria conta. A conta mostra os pedidos feitos com o mesmo e-mail.",
      "Se você pedir o aviso de um produto esgotado, guardamos o e-mail e o produto só até enviar o aviso.",
      "Se você avaliar um produto, publicamos a nota, o comentário, o seu primeiro nome e a inicial do sobrenome. Trocas e devoluções ficam registradas junto do pedido.",
      "Automaticamente: endereço IP e informações do navegador, para segurança e para limitar abusos.",
      "Os dados do cartão são digitados em um formulário do Mercado Pago. Esta loja não recebe nem guarda o número do cartão.",
    ),
    section(
      "Para que usamos",
      "Para processar o pagamento, entregar o pedido, enviar avisos sobre ele e atender você (execução de contrato).",
      "Para cumprir obrigações fiscais, de defesa do consumidor e de guarda de registros (obrigação legal).",
      "Para prevenir fraudes e proteger a loja (legítimo interesse). Não vendemos os seus dados e não enviamos publicidade sem o seu consentimento.",
    ),
    section("Com quem compartilhamos", ...sharing(store)),
    cookieSection(store),
    section(
      "Por quanto tempo guardamos",
      "Os dados do pedido são mantidos pelo prazo exigido pela legislação fiscal e para a defesa de direitos. Registros de acesso são mantidos por pelo menos seis meses (Marco Civil da Internet). Depois disso, os dados são apagados ou anonimizados.",
    ),
    section(
      "Seus direitos",
      "A Lei Geral de Proteção de Dados (Lei 13.709/2018) garante: confirmar se tratamos os seus dados, acessar, corrigir, pedir anonimização, bloqueio ou exclusão, pedir portabilidade, saber com quem foram compartilhados e revogar o consentimento.",
      `Para exercer esses direitos, escreva ${reach(store)}. Se não for atendido, você pode procurar a Autoridade Nacional de Proteção de Dados (ANPD) ou os órgãos de defesa do consumidor.`,
    ),
  ],
  terms: (store) => [
    section("Fornecedor", supplier(store)),
    section(
      "Pedidos e preços",
      "Os preços, o frete e o total são mostrados antes do fechamento do pedido. Vale o preço informado no momento em que o pedido é fechado.",
      "Quando o produto é vendido por medida, a quantidade respeita o mínimo e o passo informados na página dele.",
      "O estoque é reservado por tempo limitado enquanto o pagamento não é confirmado. Se faltar produto depois do pagamento, avisaremos você, que poderá escolher entre outro produto, uma nova data ou a devolução do valor pago.",
    ),
    section(
      "Pagamento",
      "O pagamento é processado pelo Mercado Pago, nas formas oferecidas no fechamento do pedido. Descontos ou acréscimos por forma de pagamento aparecem antes da confirmação. O pedido só é preparado depois que o pagamento é aprovado.",
    ),
    section(
      "Entrega",
      store.shippingPolicyText ??
        "As opções de entrega, com preço e prazo estimado, aparecem no fechamento do pedido, conforme o CEP. O prazo começa a contar da aprovação do pagamento.",
      "Confira o endereço antes de confirmar e o pacote ao receber.",
    ),
    section(
      "Cancelamento, trocas e privacidade",
      "As regras de desistência, troca e defeito estão na página Trocas e devoluções. O uso dos dados pessoais está na Política de privacidade.",
    ),
    section(
      "Atendimento e foro",
      `Fale com a loja ${reach(store)}. Aplica-se o Código de Defesa do Consumidor (Lei 8.078/1990), e fica eleito o foro do domicílio do consumidor.`,
    ),
  ],
  returns: (store) => [
    section(
      "Desistência da compra",
      "Pelo artigo 49 do Código de Defesa do Consumidor, você pode desistir de uma compra pela internet em até 7 dias corridos depois de receber o produto, sem precisar justificar.",
      "Devolvemos todo o valor pago, inclusive o frete. A devolução do produto é combinada com a loja, sem custo para você.",
    ),
    section(
      "Produto com defeito",
      "Você tem 30 dias para reclamar de produtos não duráveis e 90 dias para produtos duráveis, contados da entrega. Quando o defeito não é aparente, o prazo começa quando ele aparece.",
      "A loja tem até 30 dias para resolver. Se não resolver, você pode escolher entre a troca por outro produto igual, a devolução do valor pago ou o abatimento do preço (artigo 18). Quando o defeito impede o uso de um produto essencial, a escolha é imediata.",
    ),
    section(
      "Produto errado, incompleto ou danificado no transporte",
      "Avise a loja assim que perceber, de preferência com fotos do produto e da embalagem. Enviaremos o item correto ou devolveremos o valor.",
    ),
    section(
      "Como pedir",
      `Escreva ${reach(store)} informando o número do pedido. O reembolso é feito pelo mesmo meio de pagamento; o prazo para aparecer depende do banco ou da operadora do cartão.`,
    ),
    section("Fornecedor", supplier(store)),
  ],
};

export function buildLegalPage(kind: LegalKind, store: StoreConfig) {
  const custom = store.legal.texts[kind];
  return { title: legalPages[kind].title, sections: custom ? parseLegalText(custom) : templates[kind](store) };
}
