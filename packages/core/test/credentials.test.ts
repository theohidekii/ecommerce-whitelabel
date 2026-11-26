import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "../src/credentials";

const key = randomBytes(32).toString("base64");
const owner = { provider: "mercado_pago", name: "access_token" };

describe("credenciais cifradas", () => {
  it("decifra o que cifrou, sem guardar o texto puro", () => {
    const sealed = encryptSecret("segredo-123", key, owner);
    expect(Buffer.from(sealed.ciphertext, "base64").toString()).not.toContain("segredo");
    expect(decryptSecret(sealed, key, owner)).toBe("segredo-123");
  });

  it("usa um IV novo a cada vez", () => {
    expect(encryptSecret("a", key, owner).iv).not.toBe(encryptSecret("a", key, owner).iv);
  });

  it("falha com outra chave", () => {
    const sealed = encryptSecret("a", key, owner);
    expect(() => decryptSecret(sealed, randomBytes(32).toString("base64"), owner)).toThrow();
  });

  it("falha se o segredo for copiado para outra credencial", () => {
    const sealed = encryptSecret("a", key, owner);
    expect(() => decryptSecret(sealed, key, { ...owner, name: "webhook_secret" })).toThrow();
  });

  it("falha se a etiqueta de autenticação for truncada", () => {
    const sealed = encryptSecret("a", key, owner);
    const authTag = Buffer.from(sealed.authTag, "base64").subarray(0, 4).toString("base64");
    expect(() => decryptSecret({ ...sealed, authTag }, key, owner)).toThrow();
  });

  it("recusa chave que não tem 32 bytes", () => {
    expect(() => encryptSecret("a", "Y3VydGE=", owner)).toThrow("CREDENTIALS_KEY");
  });
});
