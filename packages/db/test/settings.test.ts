import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import { listStoreSettings, saveStoreSettings } from "../src/settings";
import { createTestDatabase, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: ReturnType<typeof createDb>;

beforeAll(async () => {
  db = await createTestDatabase({ seed: false });
  client = createDb(db.url);
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

describe("store_settings", () => {
  it("grava, atualiza sem apagar as outras chaves e lê", async () => {
    await saveStoreSettings(client, [
      { key: "store.name", value: "A" },
      { key: "checkout.reservation_ttl_minutes", value: 50 },
    ]);
    await saveStoreSettings(client, [
      { key: "store.name", value: "B" },
      { key: "theme.colors", value: { primary: "#000000" } },
    ]);
    const rows = await listStoreSettings(client);
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toEqual({
      "store.name": "B",
      "checkout.reservation_ttl_minutes": 50,
      "theme.colors": { primary: "#000000" },
    });
  });

  it("devolve como texto o que é texto, mesmo parecendo número ou JSON", async () => {
    const values = { "contact.phone": "11988887777", "analytics.meta_pixel_id": "1234567890123456789", "store.name": "true" };
    await saveStoreSettings(client, Object.entries(values).map(([key, value]) => ({ key, value })));
    const rows = await listStoreSettings(client);
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toMatchObject(values);
  });

  it("apaga as chaves pedidas", async () => {
    await saveStoreSettings(client, [{ key: "contact.phone", value: "1" }]);
    await saveStoreSettings(client, [], ["contact.phone"]);
    expect((await listStoreSettings(client)).map((r) => r.key)).not.toContain("contact.phone");
  });

  it("não faz nada com uma lista vazia", async () => {
    await expect(saveStoreSettings(client, [])).resolves.toBeUndefined();
  });
});
