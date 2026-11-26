import { describe, expect, it } from "vitest";
import { createMelhorEnvio } from "../src/melhor-envio";
import { lookupZipCode } from "../src/viacep";

function fakeFetch(status: number, body: unknown) {
  const requests: Request[] = [];
  const send = async (request: Request) => {
    requests.push(request);
    return Response.json(body, { status });
  };
  return { requests, send };
}

const options = {
  token: "tok",
  originZip: "01001000",
  services: ["1", "2"],
  userAgent: "Loja (contato@example.test)",
};
const parcel = { weightGrams: 1250, lengthCm: 30, widthCm: 20, heightCm: 10 };

describe("Melhor Envio (MelhorEnvioFreteTest)", () => {
  it("envia o pacote em kg e cm e devolve os serviços em centavos", async () => {
    const { requests, send } = fakeFetch(200, [
      { id: 1, name: "PAC", price: "23.45", delivery_time: 7 },
      { id: 2, name: "SEDEX", price: "40.00", custom_price: "38.10", delivery_time: 2 },
      { id: 3, name: "Indisponível", error: "não atende" },
    ]);
    const quotes = await createMelhorEnvio(options, send)("20040020", parcel);

    expect(quotes).toEqual([
      { id: "carrier:1", name: "PAC", description: "Entrega em até 7 dias úteis", cents: 2345 },
      { id: "carrier:2", name: "SEDEX", description: "Entrega em até 2 dias úteis", cents: 3810 },
    ]);
    const [request] = requests;
    expect(request?.url).toBe("https://melhorenvio.com.br/api/v2/me/shipment/calculate");
    expect(request?.headers.get("authorization")).toBe("Bearer tok");
    expect(request?.headers.get("user-agent")).toBe("Loja (contato@example.test)");
    expect(await request!.json()).toEqual({
      from: { postal_code: "01001000" },
      to: { postal_code: "20040020" },
      package: { weight: 1.25, length: 30, width: 20, height: 10 },
      services: "1,2",
    });
  });

  it("falha em resposta de erro", async () => {
    await expect(createMelhorEnvio(options, fakeFetch(401, {}).send)("20040020", parcel)).rejects.toThrow("401");
  });

  it("ignora serviço sem preço válido ou resposta que não é lista", async () => {
    const odd = fakeFetch(200, [{ id: 1, price: "abc" }, { id: 2 }]);
    expect(await createMelhorEnvio(options, odd.send)("20040020", parcel)).toEqual([]);
    expect(await createMelhorEnvio(options, fakeFetch(200, { message: "x" }).send)("20040020", parcel)).toEqual([]);
  });
});

describe("ViaCEP", () => {
  it("devolve o endereço", async () => {
    const { requests, send } = fakeFetch(200, {
      cep: "01001-000",
      logradouro: "Praça da Sé",
      bairro: "Sé",
      localidade: "São Paulo",
      uf: "SP",
    });
    expect(await lookupZipCode("01001000", send)).toEqual({
      street: "Praça da Sé",
      district: "Sé",
      city: "São Paulo",
      state: "SP",
    });
    expect(requests[0]?.url).toBe("https://viacep.com.br/ws/01001000/json/");
  });

  it("devolve nulo para CEP inexistente, inválido ou serviço fora do ar", async () => {
    expect(await lookupZipCode("99999999", fakeFetch(200, { erro: "true" }).send)).toBeNull();
    expect(await lookupZipCode("99999999", fakeFetch(500, {}).send)).toBeNull();
    const broken = async () => Promise.reject(new Error("rede"));
    expect(await lookupZipCode("99999999", broken)).toBeNull();
    const { requests, send } = fakeFetch(200, {});
    expect(await lookupZipCode("../x", send)).toBeNull();
    expect(requests).toEqual([]);
  });
});
