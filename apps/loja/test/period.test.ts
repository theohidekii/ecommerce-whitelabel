import { describe, expect, it } from "vitest";
import { readPeriod } from "../src/lib/period";

describe("período do relatório", () => {
  it("usa os últimos 30 dias quando não se pede outro", () => {
    expect(readPeriod({}, "2026-03-30")).toEqual({ from: "2026-03-01", to: "2026-03-30" });
  });

  it("aceita o pedido e ignora datas impossíveis ou invertidas", () => {
    expect(readPeriod({ de: "2026-01-01", ate: "2026-01-31" }, "2026-03-30")).toEqual({ from: "2026-01-01", to: "2026-01-31" });
    expect(readPeriod({ de: "2026-02-31", ate: "x" }, "2026-03-30")).toEqual({ from: "2026-03-01", to: "2026-03-30" });
    expect(readPeriod({ de: "2026-04-01" }, "2026-03-30").from).toBe("2026-03-01");
  });
});
