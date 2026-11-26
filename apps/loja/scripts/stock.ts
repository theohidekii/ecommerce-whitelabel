/**
 * Estoque pelo terminal, enquanto não há painel. As quantidades são digitadas na
 * unidade de venda do produto (ex.: 30,5 para um produto vendido por metro).
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { formatQuantity, parseQuantity } from "@skale/core";
import { createDb } from "@skale/db/client";
import {
  adjustStock,
  findStockUnit,
  findVariantUnit,
  listStock,
  receiveStock,
  releaseExpiredReservations,
  setStockUnitSellable,
  StockError,
} from "@skale/db/stock";

const USAGE = `Uso:
  pnpm stock listar [SKU]
  pnpm stock entrada SKU QUANTIDADE [--codigo C] [--lote L] [--local P] [--motivo M]
  pnpm stock perda CODIGO QUANTIDADE --motivo "..."
  pnpm stock ajuste CODIGO +QUANTIDADE --motivo "..."     (-QUANTIDADE diminui)
  pnpm stock bloquear CODIGO
  pnpm stock liberar CODIGO
  pnpm stock expirar`;

const envFile = fileURLToPath(new URL("../../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

class UsageError extends Error {}

function required<T>(value: T | null | undefined, message = USAGE): T {
  if (value === null || value === undefined || value === "") throw new UsageError(message);
  return value;
}

const quantityOf = (text: string, scale: number) =>
  required(parseQuantity(text, scale), `Quantidade inválida para este produto: ${text}`);

async function run(db: ReturnType<typeof createDb>, args: string[]) {
  // "-2" não é uma opção: o sinal do ajuste é tratado como parte da quantidade.
  const signed = args.map((arg) => (/^-\d/.test(arg) ? `=${arg}` : arg));
  const { values, positionals } = parseArgs({
    args: signed,
    allowPositionals: true,
    options: {
      codigo: { type: "string" },
      lote: { type: "string" },
      local: { type: "string" },
      motivo: { type: "string" },
    },
  });
  const [command, target, amount] = positionals;

  switch (command) {
    case "listar": {
      const lots = await listStock(db, target);
      if (lots.length === 0) return console.log("Nenhum lote.");
      console.table(
        lots.map((lot) => {
          const unit = { symbol: lot.unitSymbol, scale: lot.unitScale };
          return {
            SKU: lot.sku,
            Código: lot.code,
            Lote: lot.lotCode ?? "",
            Saldo: formatQuantity(lot.balance, unit),
            Reservado: formatQuantity(lot.reserved, unit),
            Disponível: formatQuantity(lot.available, unit),
            Venda: lot.sellable ? "sim" : "bloqueado",
          };
        }),
      );
      return;
    }
    case "entrada": {
      const sku = required(target);
      const unit = required(await findVariantUnit(db, sku), `SKU não encontrado: ${sku}`);
      const created = await receiveStock(db, {
        sku,
        quantity: quantityOf(required(amount), unit.scale),
        ...(values.codigo ? { code: values.codigo } : {}),
        ...(values.lote ? { lotCode: values.lote } : {}),
        ...(values.local ? { location: values.local } : {}),
        ...(values.motivo ? { reason: values.motivo } : {}),
      });
      return console.log(`Entrada registrada no lote ${created.code}.`);
    }
    case "perda":
    case "ajuste": {
      const code = required(target);
      const reason = required(values.motivo, 'Informe o motivo com --motivo "..."');
      const unit = required(await findStockUnit(db, code), `Lote não encontrado: ${code}`);
      const text = required(amount).replace(/^=/, "");
      const size = quantityOf(text.replace(/^[+-]/, ""), unit.scale);
      const negative = command === "perda" || text.startsWith("-");
      await adjustStock(db, {
        code,
        quantity: negative ? -size : size,
        type: command === "perda" ? "loss" : "adjustment",
        reason,
      });
      return console.log("Lançamento registrado.");
    }
    case "bloquear":
    case "liberar":
      await setStockUnitSellable(db, required(target), command === "liberar");
      return console.log(command === "liberar" ? "Lote liberado." : "Lote bloqueado para venda.");
    case "expirar":
      return console.log(`${await releaseExpiredReservations(db)} reservas vencidas encerradas.`);
    default:
      throw new UsageError(USAGE);
  }
}

if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL (veja .env.example)");
const db = createDb(process.env.DATABASE_URL);
try {
  await run(db, process.argv.slice(2).filter((arg) => arg !== "--"));
} catch (error) {
  if (!(error instanceof UsageError || error instanceof StockError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
