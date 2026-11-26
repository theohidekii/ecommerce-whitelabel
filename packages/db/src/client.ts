import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../schema";

/** Um pool por processo; quem chama guarda a instância. */
export function createDb(connectionString: string) {
  return drizzle({ connection: { connectionString }, schema, casing: "snake_case" });
}

export type Db = ReturnType<typeof createDb>;
