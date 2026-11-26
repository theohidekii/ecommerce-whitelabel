import "server-only";
import { createStoreConfigLoader } from "@skale/core";
import { listStoreSettings } from "@skale/db/settings";
import { cache } from "react";
import { getDb } from "./db";

const load = createStoreConfigLoader({
  fetchSettings: () => listStoreSettings(getDb()),
  // Uma mudança no banco aparece no site em até 1 minuto, sem novo deploy.
  ttlMs: 60_000,
  env: { STORE_NAME: process.env.STORE_NAME, STORE_DOMAIN: process.env.STORE_DOMAIN },
});

/** Mesma configuração durante toda a renderização de um pedido. */
export const getStoreConfig = cache(load);
