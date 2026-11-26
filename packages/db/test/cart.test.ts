import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addToCart, applyCoupon, CartError, getCart, removeCartItem, removeCoupon, setCartQuantity } from "../src/cart";
import { createDb, type Db } from "../src/client";
import { createTestDatabase, one, type TestDatabase } from "./helpers";

let db: TestDatabase;
let client: Db;

beforeAll(async () => {
  db = await createTestDatabase();
  client = createDb(db.url);
});
afterAll(async () => {
  await client.$client.end();
  await db.drop();
});

const store = { pricing: { pixDiscountBps: 500, cardSurchargeBps: 300 } };

const variant = async (sku: string) =>
  Number((await one<{ id: string }>(db.pool, "SELECT id FROM product_variants WHERE sku = $1", [sku])).id);

/** Carrinho novo com um item; devolve o token. */
async function cartWith(sku: string, quantity: number) {
  const { token } = await addToCart(client, null, await variant(sku), quantity);
  return token;
}

const view = (token: string | null) => getCart(client, token, store);

const failsWith = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toMatchObject({ name: "CartError", code });

describe("carrinho (CarrinhoVarianteTest)", () => {
  it("cria o carrinho no primeiro item, com preço decidido pelo servidor", async () => {
    const token = await cartWith("TRI-AZUL", 100);
    const cart = await view(token);
    expect(cart?.items).toMatchObject([
      { sku: "TRI-AZUL", quantity: 100, unitPriceCents: 2490, totalCents: 2490, options: { Cor: "Azul" } },
    ]);
    expect(cart?.totals).toMatchObject({ subtotalCents: 2490, totalCents: 2490, pixDiscountCents: 0 });
  });

  it("soma a quantidade da mesma variante e separa variantes diferentes", async () => {
    const token = await cartWith("TRI-AZUL", 100);
    await addToCart(client, token, await variant("TRI-AZUL"), 50);
    await addToCart(client, token, await variant("TRI-BRANCO"), 60);
    expect((await view(token))?.items.map((i) => [i.sku, i.quantity])).toEqual([
      ["TRI-AZUL", 150],
      ["TRI-BRANCO", 60],
    ]);
  });

  it("não cria dois carrinhos para o mesmo token em pedidos simultâneos", async () => {
    const token = await cartWith("TRI-AZUL", 100);
    const id = await variant("TRI-AZUL");
    await Promise.all([1, 2, 3, 4].map(() => addToCart(client, token, id, 10)));
    expect((await view(token))?.items).toMatchObject([{ quantity: 140 }]);
  });

  it("um token desconhecido ou malformado começa um carrinho novo", async () => {
    const id = await variant("TRI-AZUL");
    for (const bad of ["nao-e-uuid", "00000000-0000-4000-8000-000000000000"]) {
      const { token } = await addToCart(client, bad, id, 100);
      expect(token).not.toBe(bad);
    }
    expect(await view("nao-e-uuid")).toBeNull();
    expect(await view(null)).toBeNull();
  });

  it("aplica mínimo, passo e estoque ao total do item", async () => {
    const id = await variant("TRI-AZUL");
    await failsWith(addToCart(client, null, id, 40), "below_minimum");
    await failsWith(addToCart(client, null, id, 55), "off_step");
    await failsWith(addToCart(client, null, id, 6000), "insufficient");
    const token = await cartWith("TRI-AZUL", 3000);
    await failsWith(addToCart(client, token, id, 2010), "insufficient");
    expect((await view(token))?.items[0]?.quantity).toBe(3000);
  });

  it("recusa variante inexistente ou fora de venda", async () => {
    await failsWith(addToCart(client, null, 999999, 100), "unavailable");
    await db.pool.query("UPDATE product_variants SET active = false WHERE sku = 'MMP-PRETO'");
    await failsWith(addToCart(client, null, await variant("MMP-PRETO"), 100), "unavailable");
    await db.pool.query("UPDATE product_variants SET active = true WHERE sku = 'MMP-PRETO'");
  });

  it("altera e remove só itens do próprio carrinho", async () => {
    const [mine, other] = [await cartWith("TRI-AZUL", 100), await cartWith("TRI-AZUL", 100)];
    const theirItem = (await view(other))!.items[0]!.id;
    await failsWith(setCartQuantity(client, mine, theirItem, 200), "not_found");
    await failsWith(removeCartItem(client, mine, theirItem), "not_found");

    const myItem = (await view(mine))!.items[0]!.id;
    await setCartQuantity(client, mine, myItem, 200);
    expect((await view(mine))?.totals.subtotalCents).toBe(4980);
    await removeCartItem(client, mine, myItem);
    expect((await view(mine))?.items).toEqual([]);
  });

  it("mostra o preço atual, não o da hora em que o item entrou", async () => {
    const token = await cartWith("LIN-CRU", 100);
    await db.pool.query("UPDATE product_variants SET price_cents = 1000 WHERE sku = 'LIN-CRU'");
    expect((await view(token))?.totals.subtotalCents).toBe(1000);
    await db.pool.query("UPDATE product_variants SET price_cents = NULL WHERE sku = 'LIN-CRU'");
  });

  it("marca o item que deixou de poder ser comprado", async () => {
    const token = await cartWith("LIN-TERRACOTA", 100);
    await db.pool.query("UPDATE products SET active = false WHERE slug = 'linho-puro'");
    expect((await view(token))?.items[0]?.problem).toBe("unavailable");
    await db.pool.query("UPDATE products SET active = true WHERE slug = 'linho-puro'");
    expect((await view(token))?.items[0]?.problem).toBeNull();
  });
});

describe("cupom no carrinho", () => {
  it("aplica, recalcula e remove", async () => {
    const token = await cartWith("LIN-CRU", 100); // 89,90
    await applyCoupon(client, token, " bemvindo10 ");
    expect((await view(token))?.coupon).toEqual({ code: "BEMVINDO10", discountCents: 899, message: null });
    expect((await view(token))?.totals.totalCents).toBe(8091);
    await removeCoupon(client, token);
    expect((await view(token))?.coupon).toBeNull();
  });

  it("recusa com a mensagem do motivo, sem gravar", async () => {
    const token = await cartWith("TRI-AZUL", 100); // 24,90, abaixo do mínimo de 50
    await failsWith(applyCoupon(client, token, "BEMVINDO10"), "coupon");
    await expect(applyCoupon(client, token, "NAOEXISTE")).rejects.toThrow("Cupom inválido.");
    await expect(applyCoupon(client, token, "BEMVINDO10")).rejects.toThrow("pedido mínimo");
    expect((await view(token))?.coupon).toBeNull();
  });

  it("deixa de descontar quando o carrinho cai abaixo do mínimo, e volta depois", async () => {
    const token = await cartWith("LIN-CRU", 100);
    await applyCoupon(client, token, "BEMVINDO10");
    const itemId = (await view(token))!.items[0]!.id;
    await setCartQuantity(client, token, itemId, 50);
    const cart = await view(token);
    expect(cart?.coupon).toMatchObject({ discountCents: 0 });
    expect(cart?.coupon?.message).toContain("pedido mínimo");
    await setCartQuantity(client, token, itemId, 100);
    expect((await view(token))?.coupon?.discountCents).toBe(899);
  });

  it("não aplica em carrinho vazio ou inexistente", async () => {
    await failsWith(applyCoupon(client, null, "BEMVINDO10"), "not_found");
  });

  it("é um CartError", async () => {
    await expect(applyCoupon(client, null, "X")).rejects.toBeInstanceOf(CartError);
  });
});
