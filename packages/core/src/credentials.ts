import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM para a tabela `credentials`. Só no servidor (por isso não é
 * reexportado pelo índice do pacote).
 */

export type SealedSecret = { ciphertext: string; iv: string; authTag: string };
/** Linha dona do segredo; entra na autenticação para o valor não ser trocado de lugar. */
export type SecretOwner = { provider: string; name: string };

const ALGORITHM = "aes-256-gcm";
const TAG_BYTES = 16;

function readKey(base64: string) {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new Error("CREDENTIALS_KEY precisa ter 32 bytes em base64");
  return key;
}

const aad = ({ provider, name }: SecretOwner) => Buffer.from(JSON.stringify([provider, name]));

export function encryptSecret(plain: string, key: string, owner: SecretOwner): SealedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, readKey(key), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(aad(owner));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptSecret(sealed: SealedSecret, key: string, owner: SecretOwner): string {
  const decipher = createDecipheriv(ALGORITHM, readKey(key), Buffer.from(sealed.iv, "base64"), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(aad(owner));
  decipher.setAuthTag(Buffer.from(sealed.authTag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ciphertext, "base64")), decipher.final()]).toString("utf8");
}
