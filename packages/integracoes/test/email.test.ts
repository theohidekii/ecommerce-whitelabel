import { describe, expect, it } from "vitest";
import { smtpConfigFromEnv } from "../src/email";

describe("SMTP", () => {
  const env = { SMTP_HOST: "smtp.example.test", SMTP_FROM: "loja@example.test" };

  it("fica desligado sem servidor ou remetente", () => {
    expect(smtpConfigFromEnv({})).toBeNull();
    expect(smtpConfigFromEnv({ SMTP_HOST: "x" })).toBeNull();
  });

  it("só aceita enviar sem criptografia se isso for pedido", () => {
    expect(smtpConfigFromEnv({ ...env, SMTP_PORT: "25" })).toMatchObject({ requireTLS: true });
    expect(smtpConfigFromEnv({ ...env, SMTP_ALLOW_PLAINTEXT: "true" })).toMatchObject({ requireTLS: false });
    expect(smtpConfigFromEnv({ ...env, SMTP_ALLOW_PLAINTEXT: "1" })).toMatchObject({ requireTLS: true });
  });

  it("usa 587 por padrão e TLS direto na 465", () => {
    expect(smtpConfigFromEnv(env)).toEqual({
      host: "smtp.example.test",
      port: 587,
      secure: false,
      requireTLS: true,
      from: "loja@example.test",
    });
    expect(smtpConfigFromEnv({ ...env, SMTP_PORT: "465", SMTP_USER: "u", SMTP_PASSWORD: "p" })).toMatchObject({
      port: 465,
      secure: true,
      auth: { user: "u", pass: "p" },
    });
  });
});
