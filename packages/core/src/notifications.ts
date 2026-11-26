/** E-mails sobre o pedido. */
import { formatMoney } from "./catalog";
import type { OrderStatus } from "./orders";
import { formatQuantity } from "./stock";

export type NotifiableOrder = {
  id: number;
  status: OrderStatus;
  customerName: string | null;
  customerEmail: string | null;
  totalCents: number;
  shippingCents: number;
  trackingCode: string | null;
  items: {
    quantity: number;
    unitScale: number;
    totalCents: number;
    snapshot: { productName: string; sku: string; options: Record<string, string>; unitSymbol?: string };
  }[];
};

/**
 * `purchase` registra a compra paga na medição de audiência; `charges` cancela no
 * gateway as cobranças abertas de um pedido cancelado.
 */
export type NotificationJob = "email" | "reminder" | "purchase" | "charges";

export function jobsForChange(
  from: OrderStatus,
  to: OrderStatus,
  /** O pedido já tinha sido fechado antes (o cliente reabriu e fechou de novo). */
  repeated = false,
): NotificationJob[] {
  // Um aviso de fechamento por pedido: reabrir e fechar não vira envio em série.
  if (to === "pending") return from === "cart" && !repeated ? ["email", "reminder"] : [];
  if (to === "paid") return ["email", "purchase"];
  if (to === "canceled") return ["email", "charges"];
  return ["processing", "shipped", "delivered"].includes(to) ? ["email"] : [];
}

const messages: Record<Exclude<OrderStatus, "cart"> | "reminder", [subject: string, body: string]> = {
  reminder: [
    "aguardando pagamento",
    "O seu pedido ainda está aguardando o pagamento. Acesse o pedido para concluir.",
  ],
  pending: ["recebido", "Recebemos o seu pedido. Ele será preparado assim que o pagamento for confirmado."],
  processing: ["em análise", "O pagamento do seu pedido está em análise."],
  paid: ["pago", "O pagamento foi confirmado. Vamos preparar o seu pedido."],
  shipped: ["enviado", "O seu pedido foi enviado."],
  delivered: ["entregue", "O seu pedido foi entregue. Obrigado pela compra!"],
  canceled: ["cancelado", "O seu pedido foi cancelado. Se você já pagou, entraremos em contato sobre o reembolso."],
};

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/&#60;/g, "&lt;").replace(/&#62;/g, "&gt;");

export function buildOrderEmail(
  order: NotifiableOrder,
  /** `reminder` é o lembrete de um pedido que continua sem pagamento. */
  status: Exclude<OrderStatus, "cart"> | "reminder",
  store: { name: string },
  link: string | null,
) {
  const [subject, body] = messages[status];
  const lines = [
    `Olá, ${order.customerName ?? "cliente"}.`,
    body,
    ...(status === "shipped" && order.trackingCode ? [`Código de rastreio: ${order.trackingCode}`] : []),
    order.items
      .map((item) => {
        const unit = { symbol: item.snapshot.unitSymbol ?? "", scale: item.unitScale };
        return `- ${item.snapshot.productName} (${formatQuantity(item.quantity, unit)}): ${formatMoney(item.totalCents)}`;
      })
      .join("\n"),
    `Entrega: ${formatMoney(order.shippingCents)}\nTotal: ${formatMoney(order.totalCents)}`,
  ];
  const paragraphs = lines.map((line) => `<p>${escapeHtml(line).replaceAll("\n", "<br>")}</p>`);
  if (link) paragraphs.push(`<p><a href="${escapeHtml(link)}">Acompanhar o pedido</a></p>`);

  return {
    subject: `${store.name}: pedido #${order.id} ${subject}`,
    text: [...lines, ...(link ? [`Acompanhe: ${link}`] : []), store.name].join("\n\n"),
    html: `${paragraphs.join("")}<p>${escapeHtml(store.name)}</p>`,
  };
}
