import { describe, expect, it } from "vitest";
import { afterLogin } from "../src/lib/after-login";

describe("destino depois do login", () => {
  it("volta ao produto", () => {
    expect(afterLogin("linho-puro")).toBe("/produto/linho-puro");
  });

  it.each(["", "//golpe.example", "https://golpe.example", "../admin", "a/b", "a?x=1"])("ignora %j", (value) => {
    expect(afterLogin(value)).toBe("/conta");
  });
});
