import "server-only";
import { createStoreConfigLoader } from "@skale/core";
import { listStoreSettings } from "@skale/db/settings";
import { cache } from "react";
import { getDb } from "./db";

const globals = globalThis as { skaleConfig?: ReturnType<typeof createStoreConfigLoader> };

// Um só cache por processo, para o painel conseguir limpá-lo.
const load = (globals.skaleConfig ??= createStoreConfigLoader({
  fetchSettings: () => listStoreSettings(getDb()),
  // Uma mudança no banco aparece no site em até 1 minuto, sem novo deploy.
  ttlMs: 60_000,
  env: { STORE_NAME: process.env.STORE_NAME, STORE_DOMAIN: process.env.STORE_DOMAIN },
}));

export const resetStoreConfig = () => load.reset();

/** Mesma configuração durante toda a renderização de um pedido. */
export const getStoreConfig = cache(load);
