import { describe, expect, it } from "vitest";
import { verifyTurnstileToken } from "../src/turnstile";

const answer = (body: unknown, status = 200) => {
  const requests: Request[] = [];
  return {
    requests,
    send: async (request: Request) => {
      requests.push(request);
      return Response.json(body, { status });
    },
  };
};

describe("Turnstile", () => {
  it("confere o token no Cloudflare", async () => {
    const { requests, send } = answer({ success: true });
    expect(await verifyTurnstileToken({ secret: "s", token: "t", ip: "203.0.113.7" }, send)).toBe(true);
    expect(requests[0]?.url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(Object.fromEntries(new URLSearchParams(await requests[0]!.text()))).toEqual({
      secret: "s",
      response: "t",
      remoteip: "203.0.113.7",
    });
  });

  it("recusa token vazio, resposta negativa, erro e queda do serviço", async () => {
    const check = (send: Parameters<typeof verifyTurnstileToken>[1], token = "t") =>
      verifyTurnstileToken({ secret: "s", token, ip: null }, send);
    expect(await check(answer({ success: true }).send, "")).toBe(false);
    expect(await check(answer({ success: false }).send)).toBe(false);
    expect(await check(answer({}, 500).send)).toBe(false);
    expect(await check(async () => Promise.reject(new Error("rede")))).toBe(false);
  });
});
