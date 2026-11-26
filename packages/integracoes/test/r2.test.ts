import { describe, expect, it } from "vitest";
import { createR2Storage, r2ConfigFromEnv } from "../src/r2";

const config = {
  endpoint: "https://conta.r2.example.test/",
  bucket: "loja",
  accessKeyId: "chave",
  secretAccessKey: "segredo",
};

function fakeFetch(status: number) {
  const requests: Request[] = [];
  const send = async (request: Request) => {
    requests.push(request);
    return new Response(null, { status });
  };
  return { requests, send };
}

describe("armazenamento R2", () => {
  it("envia o arquivo assinado para o bucket", async () => {
    const { requests, send } = fakeFetch(200);
    await createR2Storage(config, send).put("products/1/a b.jpg", new Uint8Array([1, 2, 3]), "image/jpeg");

    const [request] = requests;
    expect(request?.method).toBe("PUT");
    expect(request?.url).toBe("https://conta.r2.example.test/loja/products/1/a%20b.jpg");
    expect(request?.headers.get("content-type")).toBe("image/jpeg");
    expect(request?.headers.get("cache-control")).toContain("immutable");
    expect(request?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=chave\/\d{8}\/auto\/s3\//);
    expect(new Uint8Array(await request!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("falha com o status quando o envio é recusado", async () => {
    const storage = createR2Storage(config, fakeFetch(403).send);
    await expect(storage.put("k", new Uint8Array([1]), "image/png")).rejects.toThrow("403");
  });

  it("apaga, e não reclama se o arquivo já não existe", async () => {
    const ok = fakeFetch(404);
    await createR2Storage(config, ok.send).delete("k");
    expect(ok.requests[0]?.method).toBe("DELETE");
    await expect(createR2Storage(config, fakeFetch(500).send).delete("k")).rejects.toThrow("500");
  });

  it("lê a configuração do ambiente e diz o que falta", () => {
    const env = {
      R2_ENDPOINT: config.endpoint,
      R2_BUCKET: "loja",
      R2_ACCESS_KEY_ID: "chave",
      R2_SECRET_ACCESS_KEY: "segredo",
    };
    expect(r2ConfigFromEnv(env)).toEqual(config);
    expect(() => r2ConfigFromEnv({ R2_BUCKET: "loja" })).toThrow(
      "R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY",
    );
  });
});
