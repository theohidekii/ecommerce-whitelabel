import { AwsClient } from "aws4fetch";

/** Cloudflare R2 pela API compatível com S3. Serve também para outro serviço compatível. */

export type R2Config = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

const variables = {
  endpoint: "R2_ENDPOINT",
  bucket: "R2_BUCKET",
  accessKeyId: "R2_ACCESS_KEY_ID",
  secretAccessKey: "R2_SECRET_ACCESS_KEY",
} as const;

export function r2ConfigFromEnv(env: Record<string, string | undefined>): R2Config {
  const missing = Object.values(variables).filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Defina no .env: ${missing.join(", ")}`);
  return Object.fromEntries(Object.entries(variables).map(([field, name]) => [field, env[name]])) as R2Config;
}

export function createR2Storage(
  { endpoint, bucket, accessKeyId, secretAccessKey }: R2Config,
  send: (request: Request) => Promise<Response> = (request) => fetch(request),
) {
  const signer = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" });
  const base = `${endpoint.replace(/\/+$/, "")}/${bucket}`;
  const urlFor = (key: string) => `${base}/${key.split("/").map(encodeURIComponent).join("/")}`;

  return {
    async put(key: string, body: Uint8Array<ArrayBuffer>, contentType: string) {
      const request = await signer.sign(urlFor(key), {
        method: "PUT",
        body,
        headers: {
          "content-type": contentType,
          // Cada envio usa uma chave nova, então o arquivo nunca muda.
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
      const response = await send(request);
      if (!response.ok) throw new Error(`R2 recusou o envio de ${key}: HTTP ${response.status}`);
    },

    async delete(key: string) {
      const response = await send(await signer.sign(urlFor(key), { method: "DELETE" }));
      if (!response.ok && response.status !== 404) {
        throw new Error(`R2 não apagou ${key}: HTTP ${response.status}`);
      }
    },
  };
}
