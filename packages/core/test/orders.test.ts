import { describe, expect, it } from "vitest";
import { canTransition, gatewayPaymentStatus, isValidCpf, parseCheckoutForm } from "../src";

describe("estados do pedido", () => {
  it("segue o caminho normal", () => {
    expect(canTransition("cart", "pending")).toBe(true);
    expect(canTransition("pending", "paid")).toBe(true);
    expect(canTransition("paid", "shipped")).toBe(true);
    expect(canTransition("shipped", "delivered")).toBe(true);
  });

  it("não regride um pedido pago nem ressuscita um cancelado", () => {
    expect(canTransition("paid", "pending")).toBe(false);
    expect(canTransition("paid", "processing")).toBe(false);
    expect(canTransition("shipped", "paid")).toBe(false);
    expect(canTransition("delivered", "canceled")).toBe(false);
    expect(canTransition("canceled", "paid")).toBe(false);
    expect(canTransition("cart", "paid")).toBe(false);
  });

  it("permite reabrir um pedido não pago e cancelar antes do envio", () => {
    expect(canTransition("pending", "cart")).toBe(true);
    expect(canTransition("paid", "canceled")).toBe(true);
    expect(canTransition("shipped", "canceled")).toBe(false);
  });

  it.each([
    ["approved", "paid"],
    ["rejected", "failed"],
    ["cancelled", "failed"],
    ["refunded", "refunded"],
    ["charged_back", "refunded"],
    ["pending", "pending"],
    ["in_process", "pending"],
    ["qualquer-outro", "pending"],
  ])("traduz o status %s do gateway", (gateway, expected) => {
    expect(gatewayPaymentStatus(gateway)).toBe(expected);
  });
});

describe("CPF", () => {
  it("confere os dígitos verificadores", () => {
    expect(isValidCpf("52998224725")).toBe(true);
    expect(isValidCpf("52998224724")).toBe(false);
    expect(isValidCpf("11111111111")).toBe(false);
    expect(isValidCpf("123")).toBe(false);
  });
});

describe("formulário do checkout", () => {
  const valid = {
    name: " Maria Silva ",
    email: "Maria@Example.test",
    phone: "(11) 98888-7777",
    cpf: "529.982.247-25",
    zipCode: "01001-000",
    street: "Praça da Sé",
    number: "100",
    complement: "",
    district: "Sé",
    city: "São Paulo",
    state: "sp",
    shippingId: "table:economico",
    paymentMethod: "pix",
  };

  it("normaliza os dados", () => {
    const result = parseCheckoutForm(valid);
    expect(result).toEqual({
      ok: true,
      data: {
        customer: { name: "Maria Silva", email: "maria@example.test", phone: "11988887777", cpf: "52998224725" },
        address: {
          zipCode: "01001000",
          street: "Praça da Sé",
          number: "100",
          district: "Sé",
          city: "São Paulo",
          state: "SP",
          country: "BR",
        },
        shippingId: "table:economico",
        paymentMethod: "pix",
      },
    });
  });

  it("aponta cada campo errado com uma mensagem", () => {
    const result = parseCheckoutForm({
      ...valid,
      name: "x",
      email: "x",
      cpf: "000",
      state: "XX",
      shippingId: "",
      paymentMethod: "boleto",
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual(
      ["cpf", "email", "name", "paymentMethod", "shippingId", "state"],
    );
  });

  it("trata campo ausente como vazio", () => {
    expect(parseCheckoutForm({}).ok).toBe(false);
  });
});

describe("nome do comprador (vai no e-mail da loja)", () => {
  const form = (name: string) =>
    parseCheckoutForm({
      name,
      email: "a@example.test",
      phone: "11988887777",
      cpf: "52998224725",
      zipCode: "01001000",
      street: "Rua",
      number: "1",
      district: "B",
      city: "C",
      state: "SP",
      shippingId: "pickup",
      paymentMethod: "pix",
    });

  it.each(["Maria da Silva", "João D'Ávila-Souza Jr.", "J. R. Gonçalves", "Ana Lúcia O’Neill"])("aceita %s", (name) => {
    expect(form(name).ok).toBe(true);
  });

  it.each([
    "Acesse http://golpe.example",
    "visite golpe.com agora",
    "www.golpe",
    "Maria\nSua conta foi bloqueada",
    "Ganhe 1000 reais",
    "Maria <b>",
    "a".repeat(81),
  ])("recusa %j", (name) => {
    expect(form(name)).toMatchObject({ ok: false, errors: { name: expect.any(String) } });
  });
});
