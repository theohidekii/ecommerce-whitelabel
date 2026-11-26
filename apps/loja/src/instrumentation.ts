/**
 * Roda uma vez quando o servidor sobe. Encerra as reservas vencidas a cada
 * minuto. Elas já não contam no disponível; isto só mantém os registros em dia.
 */
export async function register() {
  const url = process.env.DATABASE_URL;
  if (process.env.NEXT_RUNTIME !== "nodejs" || !url) return;

  const { createDb } = await import("@skale/db/client");
  const { releaseExpiredReservations } = await import("@skale/db/stock");
  const db = createDb(url);

  setInterval(() => {
    releaseExpiredReservations(db).catch((error: unknown) => {
      console.error("Falha ao encerrar reservas vencidas", error);
    });
  }, 60_000).unref();
}
