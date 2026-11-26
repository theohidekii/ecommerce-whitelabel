/** Usuários do painel: senha, bloqueio por tentativas e sessões. */
import { createHash, randomBytes } from "node:crypto";
import { passwordProblem, staffPermissions, type Role } from "@skale/core";
import { hashPassword, verifyPassword } from "@skale/core/passwords";
import { and, asc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { auditLog, sessions, users } from "../schema";
import type { Db } from "./client";

export const SESSION_HOURS = 12;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export class AuthError extends Error {
  override name = "AuthError";
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const byEmail = (email: string) => sql`lower(${users.email}) = lower(${email.trim()})`;

/** Usado quando o e-mail não existe, para a resposta demorar o mesmo. */
let decoy: Promise<string> | undefined;

export async function createUser(
  db: Db,
  input: {
    name: string;
    email: string;
    password: string;
    role: Role;
    permissions?: string[];
    mustChangePassword?: boolean;
  },
) {
  const email = input.email.trim().toLowerCase();
  const problem = passwordProblem(input.password, email);
  if (problem) throw new AuthError(problem);
  const [created] = await db
    .insert(users)
    .values({
      name: input.name.trim(),
      email,
      passwordHash: await hashPassword(input.password),
      role: input.role,
      permissions: input.permissions ?? [],
      mustChangePassword: input.mustChangePassword ?? false,
    })
    .onConflictDoNothing()
    .returning({ id: users.id });
  if (!created) throw new AuthError("Já existe um usuário com este e-mail.");
  return created.id;
}

export type LoginResult = { ok: true; token: string } | { ok: false; reason: "invalid" | "locked" };

export async function login(
  db: Db,
  input: { email: string; password: string; ipAddress?: string | null; userAgent?: string | null },
): Promise<LoginResult> {
  const [user] = await db.select().from(users).where(byEmail(input.email));
  if (!user || user.role === "customer") {
    await verifyPassword(input.password, await (decoy ??= hashPassword("senha de comparacao")));
    return { ok: false, reason: "invalid" };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) return { ok: false, reason: "locked" };

  if (!(await verifyPassword(input.password, user.passwordHash))) {
    // Incremento no próprio banco: tentativas simultâneas contam todas.
    await db
      .update(users)
      .set({
        failedLoginAttempts: sql`case when ${users.failedLoginAttempts} + 1 >= ${MAX_ATTEMPTS} then 0 else ${users.failedLoginAttempts} + 1 end`,
        lockedUntil: sql`case when ${users.failedLoginAttempts} + 1 >= ${MAX_ATTEMPTS}
          then now() + make_interval(mins => ${LOCK_MINUTES}::integer) else ${users.lockedUntil} end`,
      })
      .where(eq(users.id, user.id));
    return { ok: false, reason: "invalid" };
  }

  // Confere de novo: outra tentativa pode ter bloqueado enquanto a senha era verificada.
  const [unlocked] = await db
    .update(users)
    .set({ failedLoginAttempts: 0, lockedUntil: null })
    .where(and(eq(users.id, user.id), sql`(${users.lockedUntil} is null or ${users.lockedUntil} <= now())`))
    .returning({ id: users.id });
  if (!unlocked) return { ok: false, reason: "locked" };

  const token = randomBytes(32).toString("base64url");
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: user.id,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent?.slice(0, 300) ?? null,
    expiresAt: new Date(Date.now() + SESSION_HOURS * 3_600_000),
  });
  return { ok: true, token };
}

export async function getSessionUser(db: Db, token: string | null) {
  if (!token) return null;
  const [found] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      permissions: users.permissions,
      mustChangePassword: users.mustChangePassword,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())));
  return found ?? null;
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

export async function logout(db: Db, token: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

export async function changePassword(
  db: Db,
  input: { userId: number; current: string; next: string; keepToken: string },
) {
  const [user] = await db.select().from(users).where(eq(users.id, input.userId));
  if (!user || !(await verifyPassword(input.current, user.passwordHash))) {
    throw new AuthError("A senha atual não confere.");
  }
  const problem = passwordProblem(input.next, user.email);
  if (problem) throw new AuthError(problem);
  if (input.next === input.current) throw new AuthError("Escolha uma senha diferente da atual.");
  const passwordHash = await hashPassword(input.next);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash, mustChangePassword: false }).where(eq(users.id, user.id));
    await tx
      .delete(sessions)
      .where(and(eq(sessions.userId, user.id), ne(sessions.tokenHash, hashToken(input.keepToken))));
  });
}

/** Senha provisória definida por um administrador ou pelo terminal. */
export async function resetPassword(db: Db, email: string, password: string) {
  const problem = passwordProblem(password, email);
  if (problem) throw new AuthError(problem);
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [user] = await tx
      .update(users)
      .set({ passwordHash, mustChangePassword: true, failedLoginAttempts: 0, lockedUntil: null })
      .where(byEmail(email))
      .returning({ id: users.id });
    if (!user) throw new AuthError("Usuário não encontrado.");
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
  });
}

export function listTeam(db: Db) {
  return db
    .select({ id: users.id, name: users.name, email: users.email, role: users.role, permissions: users.permissions })
    .from(users)
    .where(ne(users.role, "customer"))
    .orderBy(asc(users.name), asc(users.id));
}

/** Mudar o próprio acesso é proibido: assim sempre sobra um administrador. */
export async function updateUserAccess(
  db: Db,
  actorId: number,
  userId: number,
  access: { role: "customer" | "store_staff" | "store_admin"; permissions: string[] },
) {
  if (actorId === userId) throw new AuthError("Você não pode mudar o próprio acesso.");
  const permissions = access.permissions.filter((p) => Object.hasOwn(staffPermissions, p));
  await db.transaction(async (tx) => {
    const [changed] = await tx
      .update(users)
      .set({ role: access.role, permissions: access.role === "store_staff" ? permissions : [] })
      // A conta da plataforma não é alterada pelo painel.
      .where(and(eq(users.id, userId), ne(users.role, "platform_admin")))
      .returning({ id: users.id });
    if (!changed) throw new AuthError("Este usuário não pode ser alterado.");
    if (access.role === "customer") await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.insert(auditLog).values({
      actorUserId: actorId,
      action: "user_access_changed",
      entityType: "user",
      entityId: String(userId),
      data: { role: access.role, permissions },
    });
  });
}
