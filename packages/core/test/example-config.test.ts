import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateStoreSettings } from "../src";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");

describe("exemplos da documentação", () => {
  it("docs/loja.exemplo.json é aceito pelo store:configure", () => {
    const rows = validateStoreSettings(JSON.parse(read("../../../docs/loja.exemplo.json")));
    expect(rows.map((row) => row.key)).toContain("shipping.config");
  });

  it("o exemplo de frete do README é válido", () => {
    const json = read("../../../README.md").split("## Frete\n")[1]!.split("```json\n")[1]!.split("```")[0]!;
    expect(() => validateStoreSettings({ "shipping.config": JSON.parse(json) })).not.toThrow();
  });
});
