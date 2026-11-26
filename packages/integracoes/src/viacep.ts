import { z } from "zod";
import { send as defaultSend, type Send } from "./http";

const address = z.object({
  logradouro: z.string(),
  bairro: z.string(),
  localidade: z.string().min(1),
  uf: z.string().length(2),
  erro: z.unknown().optional(),
});

/** Endereço de um CEP (8 dígitos), ou nulo. Falha nunca impede a compra: o cliente digita. */
export async function lookupZipCode(zipCode: string, send: Send = defaultSend) {
  if (!/^\d{8}$/.test(zipCode)) return null;
  try {
    const response = await send(
      new Request(`https://viacep.com.br/ws/${zipCode}/json/`, { signal: AbortSignal.timeout(5000) }),
    );
    if (!response.ok) return null;
    const parsed = address.safeParse(await response.json());
    if (!parsed.success || parsed.data.erro) return null;
    const { logradouro, bairro, localidade, uf } = parsed.data;
    return { street: logradouro, district: bairro, city: localidade, state: uf };
  } catch {
    return null;
  }
}
