const DAY = /^\d{4}-\d{2}-\d{2}$/;
const valid = (text: string | undefined) => !!text && DAY.test(text) && !Number.isNaN(Date.parse(`${text}T12:00:00Z`)) &&
  new Date(`${text}T12:00:00Z`).toISOString().startsWith(text);

/** Período pedido no endereço; sem ele (ou inválido), os últimos 30 dias até `today`. */
export function readPeriod(query: { de?: string | undefined; ate?: string | undefined }, today: string) {
  const to = valid(query.ate) ? query.ate! : today;
  const month = new Date(Date.parse(`${to}T12:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  const from = valid(query.de) && query.de! <= to ? query.de! : month;
  return { from, to };
}
