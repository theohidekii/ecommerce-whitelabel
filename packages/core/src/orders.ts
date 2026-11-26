/** Máquina de estados do pedido e dados do checkout. */
import { z } from "zod";
import { normalizeZipCode } from "./shipping";

export type OrderStatus = "cart" | "pending" | "processing" | "paid" | "shipped" | "delivered" | "canceled";

const transitions: Record<OrderStatus, readonly OrderStatus[]> = {
  cart: ["pending"],
  pending: ["cart", "processing", "paid", "canceled"],
  processing: ["pending", "paid", "canceled"],
  paid: ["shipped", "canceled"],
  shipped: ["delivered"],
  delivered: [],
  canceled: [],
};

export const canTransition = (from: OrderStatus, to: OrderStatus) => transitions[from].includes(to);

export const orderStatusLabels: Record<OrderStatus, string> = {
  cart: "Carrinho",
  pending: "Aguardando pagamento",
  processing: "Pagamento em análise",
  paid: "Pago",
  shipped: "Enviado",
  delivered: "Entregue",
  canceled: "Cancelado",
};

export type PaymentState = "pending" | "paid" | "failed" | "refunded";

export function gatewayPaymentStatus(status: string): PaymentState {
  if (status === "approved") return "paid";
  if (status === "rejected" || status === "cancelled") return "failed";
  if (status === "refunded" || status === "charged_back") return "refunded";
  return "pending";
}

export function isValidCpf(cpf: string) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const digit = (length: number) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return digit(9) === Number(cpf[9]) && digit(10) === Number(cpf[10]);
}

const states = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");

const digits = (value: string) => value.replace(/\D/g, "");
const required = (message: string, max = 200) => z.string().trim().min(1, message).max(max, "Texto muito longo");

/**
 * O nome abre o e-mail que a loja envia para o endereço digitado. Só letras e
 * pontuação de nome, em uma linha: assim não vira recado nem link para terceiros.
 */
export const personName = z
  .string()
  .trim()
  .min(3, "Informe o nome completo")
  .max(80, "Nome muito longo")
  .refine((v) => /^[\p{L}\p{M} .'’-]+$/u.test(v), "Use só letras no nome")
  .refine((v) => !/\.\p{L}{2}|^www\b/iu.test(v), "O nome não pode ter endereço de site");

const checkoutSchema = z.object({
  name: personName,
  email: z.string().trim().toLowerCase().pipe(z.email("E-mail inválido")),
  phone: z.string().transform(digits).refine((v) => v.length === 10 || v.length === 11, "Telefone com DDD"),
  cpf: z.string().transform(digits).refine(isValidCpf, "CPF inválido"),
  zipCode: z.string().transform((v) => normalizeZipCode(v) ?? "").refine((v) => v !== "", "CEP inválido"),
  street: required("Informe a rua"),
  number: required("Informe o número", 20),
  complement: z.string().trim().max(100).default(""),
  district: required("Informe o bairro", 100),
  city: required("Informe a cidade", 100),
  state: z.string().trim().toUpperCase().refine((v) => states.includes(v), "UF inválida"),
  shippingId: required("Escolha a entrega", 80),
  paymentMethod: z.enum(["pix", "card"], "Escolha a forma de pagamento"),
});

export type CheckoutData = {
  customer: { name: string; email: string; phone: string; cpf: string };
  address: {
    zipCode: string;
    street: string;
    number: string;
    complement?: string;
    district: string;
    city: string;
    state: string;
    country: string;
  };
  shippingId: string;
  paymentMethod: "pix" | "card";
};

export type CheckoutParse = { ok: true; data: CheckoutData } | { ok: false; errors: Record<string, string> };

export function parseCheckoutForm(input: Record<string, unknown>): CheckoutParse {
  const filled = Object.fromEntries(
    Object.keys(checkoutSchema.shape).map((key) => [key, typeof input[key] === "string" ? input[key] : ""]),
  );
  const result = checkoutSchema.safeParse(filled);
  if (!result.success) {
    const errors: Record<string, string> = {};
    for (const issue of result.error.issues) errors[String(issue.path[0])] ??= issue.message;
    return { ok: false, errors };
  }
  const { name, email, phone, cpf, shippingId, paymentMethod, complement, ...address } = result.data;
  return {
    ok: true,
    data: {
      customer: { name, email, phone, cpf },
      address: { ...address, ...(complement ? { complement } : {}), country: "BR" },
      shippingId,
      paymentMethod,
    },
  };
}
