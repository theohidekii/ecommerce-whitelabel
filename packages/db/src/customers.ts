/**
 * Conta de cliente. A senha só é definida por um link enviado ao e-mail: quem
 * não é dono do endereço não cria, não confirma nem toma a conta.
 */
import { randomBytes } from "node:crypto";
import { passwordProblem } from "@skale/core";
import { hashPassword } from "@skale/core/passwords";
import { and, count, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { addresses, loginAttempts, orders, passwordResetTokens, sessions, users, type ShippingAddress } from "../schema";
import { AuthError, createSession, hashToken } from "./auth";
import type { Db } from "./client";

const LINK_HOURS = 2;
/** E-mails com link por endereço a cada hora. */
const LINKS_PER_HOUR = 3;
/** Marcador de conta sem senha: nenhuma senha confere com ele. */
const NO_PASSWORD = "!";
const MAX_ADDRESSES = 5;

const BAD_LINK = "Este link não vale mais. Peça um novo.";

/**
 * Prepara o link para criar ou trocar a senha. Com `name` é um cadastro; sem,
 * é "esqueci a senha" (não cria conta). Nulo = nada a enviar.
 */
export function issueAccountLink(db: Db, input: { email: string; name?: string | undefined }) {
  const email = input.email.trim().toLowerCase();
  return db.transaction(async (tx) => {
    // Pedidos simultâneos para o mesmo e-mail entram em fila.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`account:${email}`}, 0))`);
    const find = () => tx.select().from(users).where(sql`lower(${users.email}) = ${email}`);
    let [user] = await find();
    if (!user) {
      if (!input.name) return null;
      await tx.insert(users).values({ name: input.name.trim(), email, passwordHash: NO_PASSWORD }).onConflictDoNothing();
      [user] = await find();
    }
    // A equipe recupera o acesso com um administrador, nunca por formulário público.
    if (!user || user.role !== "customer") return null;

    const [recent] = await tx
      .select({ total: count() })
      .from(passwordResetTokens)
      .where(
        and(eq(passwordResetTokens.userId, user.id), gt(passwordResetTokens.createdAt, sql`now() - interval '1 hour'`)),
      );
    if (recent!.total >= LINKS_PER_HOUR) return null;

    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
    const token = randomBytes(32).toString("base64url");
    await tx.insert(passwordResetTokens).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + LINK_HOURS * 3_600_000),
    });
    return { email: user.email, name: user.name, existing: user.emailVerifiedAt !== null, token };
  });
}

const usable = (token: string) =>
  and(
    eq(passwordResetTokens.tokenHash, hashToken(token)),
    isNull(passwordResetTokens.usedAt),
    gt(passwordResetTokens.expiresAt, sql`now()`),
  );

async function linkOwner(db: Db, token: string) {
  const [found] = await db
    .select({ id: users.id, email: users.email })
    .from(passwordResetTokens)
    .innerJoin(users, eq(users.id, passwordResetTokens.userId))
    .where(and(usable(token), eq(users.role, "customer")));
  return found ?? null;
}

/** Só consulta: abrir a página (ou um leitor de e-mail) não gasta o link. */
export const accountLinkWorks = async (db: Db, token: string) => !!(await linkOwner(db, token));

/** Define a senha pelo link, confirma o e-mail, encerra outras sessões e já entra. */
export async function setPasswordWithLink(
  db: Db,
  input: { token: string; password: string; ipAddress?: string | null; userAgent?: string | null },
) {
  const owner = await linkOwner(db, input.token);
  if (!owner) throw new AuthError(BAD_LINK);
  const problem = passwordProblem(input.password, owner.email);
  if (problem) throw new AuthError(problem);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const [used] = await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(usable(input.token))
      .returning({ userId: passwordResetTokens.userId });
    if (!used) throw new AuthError(BAD_LINK);
    const [user] = await tx
      .update(users)
      .set({
        passwordHash,
        emailVerifiedAt: sql`coalesce(${users.emailVerifiedAt}, now())`,
        failedLoginAttempts: 0,
        lockedUntil: null,
      })
      .where(and(eq(users.id, used.userId), eq(users.role, "customer")))
      .returning({ id: users.id });
    if (!user) throw new AuthError(BAD_LINK);
    await tx.delete(loginAttempts).where(eq(loginAttempts.userId, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    return { token: await createSession(tx, user.id, "customer", input) };
  });
}

/** Pedidos feitos com o e-mail (confirmado) da conta, inclusive os de antes dela. */
export function listCustomerOrders(db: Db, email: string) {
  return db
    .select({
      id: orders.id,
      status: orders.status,
      totalCents: orders.totalCents,
      createdAt: orders.createdAt,
      guestToken: orders.guestToken,
    })
    .from(orders)
    .where(and(sql`lower(${orders.customerEmail}) = lower(${email})`, ne(orders.status, "cart")))
    .orderBy(desc(orders.id))
    .limit(50);
}

export function listAddresses(db: Db, userId: number) {
  return db.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(desc(addresses.id));
}

export type SavedAddress = Awaited<ReturnType<typeof listAddresses>>[number];

/** Guarda o endereço usado numa compra; os mais antigos saem depois do quinto. */
export function saveAddress(db: Db, userId: number, input: Omit<ShippingAddress, "country">) {
  const values = {
    zipCode: input.zipCode,
    street: input.street,
    number: input.number,
    complement: input.complement ?? null,
    district: input.district,
    city: input.city,
    state: input.state,
  };
  return db.transaction(async (tx) => {
    // Trava a conta: duas compras juntas não repetem o endereço.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("no key update");
    const saved = await tx.select().from(addresses).where(eq(addresses.userId, userId)).orderBy(desc(addresses.id));
    const keys = Object.keys(values) as (keyof typeof values)[];
    if (saved.some((address) => keys.every((key) => address[key] === values[key]))) return;
    await tx.insert(addresses).values({ ...values, userId });
    for (const old of saved.slice(MAX_ADDRESSES - 1)) await tx.delete(addresses).where(eq(addresses.id, old.id));
  });
}

export async function deleteAddress(db: Db, userId: number, addressId: number) {
  await db.delete(addresses).where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)));
}
