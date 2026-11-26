import { describe, expect, it } from "vitest";
import { clientIpFrom, createRateLimiter } from "../src";

describe("consulta sem consumir", () => {
  it("diz se o limite já foi atingido", () => {
    let time = 0;
    const limiter = createRateLimiter({ now: () => time });
    expect(limiter.reached("k", 2)).toBe(false);
    limiter("k", 2, 1000);
    expect(limiter.reached("k", 2)).toBe(false);
    limiter("k", 2, 1000);
    expect(limiter.reached("k", 2)).toBe(true);
    expect(limiter.reached("k", 2)).toBe(true);
    time = 1000;
    expect(limiter.reached("k", 2)).toBe(false);
  });
});

describe("limite de requisições", () => {
  it("permite até o limite por janela e libera na seguinte", () => {
    let time = 0;
    const allow = createRateLimiter({ now: () => time });
    expect([1, 2, 3, 4].map(() => allow("a", 3, 1000))).toEqual([true, true, true, false]);
    expect(allow("b", 3, 1000)).toBe(true);
    time = 999;
    expect(allow("a", 3, 1000)).toBe(false);
    time = 1000;
    expect(allow("a", 3, 1000)).toBe(true);
  });

  it("não cresce sem limite quando chegam muitas chaves diferentes", () => {
    let time = 0;
    const allow = createRateLimiter({ maxKeys: 100, now: () => time });
    for (let i = 0; i < 10_000; i++) allow(`k${i}`, 1, 1000);
    expect(allow.size()).toBeLessThanOrEqual(100);
    time = 5000;
    allow("novo", 1, 1000);
    expect(allow.size()).toBe(1);
  });
});

describe("IP do visitante atrás do proxy", () => {
  const headers = (values: Record<string, string>) => new Headers(values);

  it("usa o endereço acrescentado pelo proxy, não o que o visitante mandou", () => {
    const spoofed = headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.7" });
    expect(clientIpFrom(spoofed)).toBe("203.0.113.7");
    expect(clientIpFrom(spoofed, 2)).toBe("1.1.1.1");
  });

  it("devolve nulo quando não há um IP válido", () => {
    expect(clientIpFrom(headers({}))).toBeNull();
    expect(clientIpFrom(headers({ "x-forwarded-for": "<script>" }))).toBeNull();
    expect(clientIpFrom(headers({ "x-forwarded-for": "203.0.113.7" }), 3)).toBeNull();
  });

  it("aceita IPv6", () => {
    expect(clientIpFrom(headers({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
  });
});
