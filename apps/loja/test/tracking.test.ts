import { ecommerceEvent } from "@skale/core";
import { describe, expect, it } from "vitest";
import { createTracker, type TrackingWindow } from "../src/lib/tracking";

const ids = { ga4Id: "G-ABC123DEF4", metaPixelId: "123456789012345" };
const all = { analytics: true, marketing: true };
const item = ecommerceEvent("view_item", [{ sku: "A", name: "A", totalCents: 100 }]);

/** Janela falsa: guarda os scripts pedidos e muda o endereço como o navegador. */
function browser(start = "/") {
  const scripts: string[] = [];
  const listeners: (() => void)[] = [];
  const location = new URL(start, "https://loja.example");
  const go = (url?: string | URL | null) => {
    if (url != null) location.href = new URL(url, location).href;
  };
  const target = {
    location,
    history: {
      pushState: (_data: unknown, _unused: string, url?: string | URL | null) => go(url),
      replaceState: (_data: unknown, _unused: string, url?: string | URL | null) => go(url),
    },
    document: { referrer: "" },
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    loadScript: (src: string) => scripts.push(src),
  } as unknown as TrackingWindow;
  const back = (path: string) => {
    go(path);
    listeners.forEach((listener) => listener());
  };
  /** Chamadas feitas ao Google e ao Meta, em ordem. */
  const calls = () =>
    JSON.stringify([(target.dataLayer ?? []).map((a) => Array.from(a as ArrayLike<unknown>)), target.fbq?.queue ?? []]);
  return { target, scripts, back, calls, disabled: () => target["ga-disable-G-ABC123DEF4"] };
}

describe("medição no navegador", () => {
  it("não carrega nada sem consentimento", () => {
    const { target, scripts } = browser();
    const tracker = createTracker(target, ids);
    tracker.update({});
    tracker.update({ analytics: false, marketing: false });
    tracker.page();
    tracker.event(item);
    expect(scripts).toEqual([]);
  });

  it("carrega só o que foi aceito", () => {
    const { target, scripts } = browser();
    createTracker(target, ids).update({ analytics: true, marketing: false });
    expect(scripts).toEqual(["https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4"]);
  });

  it("envia a página e os eventos, inclusive o que chegou antes do aceite", () => {
    const { target, scripts, calls } = browser("/produto/a");
    const tracker = createTracker(target, ids);
    tracker.event(item);
    tracker.update(all);
    tracker.page();
    expect(scripts).toHaveLength(2);
    for (const expected of ["page_view", "PageView", "view_item", "ViewContent"]) expect(calls()).toContain(expected);
  });

  it("nunca carrega em página de pedido, nem entrega o endereço dela", () => {
    const { target, scripts } = browser("/pedido/segredo-123");
    const tracker = createTracker(target, ids);
    tracker.update(all);
    tracker.page();
    tracker.event(item);
    expect(scripts).toEqual([]);
  });

  it("desliga antes de o endereço virar o de um pedido, e religa depois", () => {
    const { target, calls, disabled, back } = browser("/checkout");
    const tracker = createTracker(target, ids);
    tracker.update(all);
    tracker.page();

    target.history.pushState({}, "", "/pedido/segredo-123");
    expect(disabled()).toBe(true);
    tracker.page();
    tracker.event(item);

    target.history.pushState({}, "", "/carrinho");
    expect(disabled()).toBe(false);
    tracker.page();

    back("/pedido/segredo-123");
    expect(disabled()).toBe(true);
    tracker.page();
    expect(calls()).toContain("/carrinho");
    expect(calls()).not.toContain("segredo");
  });

  it("não deixa o Meta acompanhar a navegação sozinho", () => {
    const { target, calls } = browser();
    createTracker(target, ids).update(all);
    expect(target.fbq?.disablePushState).toBe(true);
    expect(calls()).toContain("autoConfig");
  });
});
