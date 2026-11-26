import { describe, expect, it } from "vitest";
import { buildOrderEmail, jobsForChange, type NotifiableOrder } from "../src";

const order: NotifiableOrder = {
  id: 12,
  status: "shipped",
  customerName: "Maria <b>",
  customerEmail: "maria@example.test",
  totalCents: 25990,
  shippingCents: 2500,
  trackingCode: "BR123",
  items: [
    {
      quantity: 250,
      unitScale: 100,
      totalCents: 23490,
      snapshot: { productName: "Linho", sku: "L-1", options: { Cor: "Cru" }, unitSymbol: "m" },
    },
  ],
};

describe("e-mail do pedido (OrderEmailNotificationTest)", () => {
  const store = { name: "Loja Teste", domain: "loja.example.test" };
  const link = "https://loja.example.test/pedido/abc";

  it("tem assunto, rastreio e link, sem interpretar dados do cliente como HTML", () => {
    const email = buildOrderEmail(order, "shipped", store, link);
    expect(email.subject).toBe("Loja Teste: pedido #12 enviado");
    expect(email.text).toContain("BR123");
    expect(email.text).toContain(link);
    expect(email.html).toContain("Maria &lt;b&gt;");
    expect(email.html).not.toContain("<b>");
    expect(email.text.replace(/\s/g, " ")).toContain("2,5 m");
  });

  it("lembra o pedido sem pagamento, com o link", () => {
    const email = buildOrderEmail(order, "reminder", store, link);
    expect(email.subject).toBe("Loja Teste: pedido #12 aguardando pagamento");
    expect(email.text).toContain(link);
  });

  it("não coloca link quando não há endereço", () => {
    expect(buildOrderEmail(order, "paid", store, null).html).not.toContain("<a ");
  });
});

describe("o que cada mudança dispara", () => {
  it.each([
    ["cart", "pending", ["email", "reminder"]],
    ["pending", "processing", ["email"]],
    ["pending", "paid", ["email", "purchase"]],
    ["paid", "shipped", ["email"]],
    ["shipped", "delivered", ["email"]],
    ["paid", "canceled", ["email", "charges"]],
    ["pending", "canceled", ["email", "charges"]],
    ["pending", "cart", []],
    ["processing", "pending", []],
  ] as const)("de %s para %s", (from, to, jobs) => {
    expect(jobsForChange(from, to)).toEqual(jobs);
  });
});

describe("fechar de novo o mesmo pedido", () => {
  it("não manda outro e-mail nem outro lembrete", () => {
    expect(jobsForChange("cart", "pending", true)).toEqual([]);
    expect(jobsForChange("pending", "paid", true)).toEqual(["email", "purchase"]);
  });
});
