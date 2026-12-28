import type { StoreConfig } from "@skale/core";

/** Endereço público da loja, só quando o domínio está configurado. */
export function baseUrl({ domain }: StoreConfig) {
  return domain && URL.canParse(`https://${domain}`) ? `https://${domain}` : null;
}
