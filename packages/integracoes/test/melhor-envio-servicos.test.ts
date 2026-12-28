import { describe, expect, it, vi } from "vitest";
import { createMelhorEnvio, listMelhorEnvioServices } from "../src/melhor-envio";

type Send = (request: Request) => Promise<Response>;
const reply = (body: unknown, status = 200) => vi.fn<Send>(async () => Response.json(body, { status }));

const catalog = [
  { id: 1, name: "PAC", status: "available", requirements: ["names"], company: { name: "Correios" } },
  { id: 15, name: "Expresso", status: "available", requirements: ["invoice"], company: { name: "Azul Cargo Express" } },
  { id: 99, name: "Antigo", status: "unavailable", requirements: [], company: { name: "X" } },
  { bad: true },
];

describe("lista de transportadoras do Melhor Envio", () => {
  it("traz só os serviços disponíveis, com o que cada um exige para a etiqueta", async () => {
    const send = reply(catalog);
    expect(await listMelhorEnvioServices({ send })).toEqual([
      { id: "1", name: "PAC", company: "Correios", needsInvoice: false, needsAgency: false },
      { id: "15", name: "Expresso", company: "Azul Cargo Express", needsInvoice: true, needsAgency: true },
    ]);
    const request = send.mock.calls[0]![0];
    expect(request.url).toBe("https://melhorenvio.com.br/api/v2/me/shipment/services");
    expect(request.headers.has("authorization")).toBe(false);
  });

  it.each([reply({ message: "x" }), reply([], 500)])("devolve nulo quando a lista não vem", async (send) => {
    expect(await listMelhorEnvioServices({ send })).toBeNull();
  });
});

describe("nome mostrado ao cliente", () => {
  it("junta a transportadora ao serviço", async () => {
    const send = reply([{ id: 3, name: ".Package", price: "10", company: { name: "Jadlog" } }]);
    const quote = createMelhorEnvio({ token: "t", originZip: "01001000", services: ["3"], userAgent: "x" }, send);
    const parcel = { weightGrams: 100, lengthCm: 20, widthCm: 15, heightCm: 5 };
    expect((await quote("20000000", parcel))[0]!.name).toBe("Jadlog .Package");
  });
});
