/**
 * Roda uma vez quando o servidor sobe. A cada minuto encerra as reservas vencidas
 * (elas já não contam no disponível; isto mantém os registros em dia) e cancela
 * os pedidos que passaram do prazo sem pagamento.
 */
export async function register() {
  const url = process.env.DATABASE_URL;
  if (process.env.NEXT_RUNTIME !== "nodejs" || !url) return;

  const { createDb } = await import("@skale/db/client");
  const { releaseExpiredReservations } = await import("@skale/db/stock");
  const db = createDb(url);

  const { cancelUnpaidOrders, startOrderWorkers } = await import("./lib/jobs");
  // Sem a fila a loja continua vendendo; os avisos ficam gravados para depois.
  startOrderWorkers().catch((error: unknown) => console.error("Falha ao iniciar a fila de avisos", error));

  let canceling = false;
  setInterval(() => {
    releaseExpiredReservations(db).catch((error: unknown) => {
      console.error("Falha ao encerrar reservas vencidas", error);
    });
    // Uma rodada por vez: com o gateway lento, ela pode passar de um minuto.
    if (canceling) return;
    canceling = true;
    cancelUnpaidOrders(db)
      .catch((error: unknown) => console.error("Falha ao cancelar pedidos sem pagamento", error))
      .finally(() => {
        canceling = false;
      });
  }, 60_000).unref();
}
