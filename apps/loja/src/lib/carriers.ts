import "server-only";
import { listMelhorEnvioServices, type CarrierService } from "@skale/integracoes";

const HOUR = 3_600_000;
let cached: { at: number; services: CarrierService[] } | undefined;

/** A lista muda pouco: guardada por uma hora. Se o Melhor Envio falhar, vale a última. */
export async function carrierServices() {
  if (cached && Date.now() - cached.at < HOUR) return cached.services;
  const services = await listMelhorEnvioServices({ baseUrl: process.env.MELHORENVIO_BASE_URL });
  if (services?.length) cached = { at: Date.now(), services };
  return cached?.services ?? null;
}

export const serviceLabel = (id: string, services: CarrierService[] | null) => {
  const found = services?.find((service) => service.id === id);
  return found ? `${found.company} ${found.name}` : `Serviço ${id}`;
};
