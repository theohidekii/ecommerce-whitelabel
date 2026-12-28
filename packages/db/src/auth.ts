/** Usuários do painel: senha, bloqueio por tentativas e sessões. */
import { createHash, randomBytes } from "node:crypto";
import { passwordProblem, staffPermissions, type Role } from "@skale/core";
import { decryptSecret, encryptSecret, type SealedSecret } from "@skale/core/credentials";
import { newTotpSecret, verifyTotp } from "@skale/core/totp";
import { hashPassword, verifyPassword } from "@skale/core/passwords";
import { and, asc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { auditLog, loginAttempts, passwordResetTokens, sessions, users } from "../schema";
import type { Db } from "./client";

export const SESSION_HOURS = 12;
export const CUSTOMER_SESSION_HOURS = 24 * 30;
/** Erros seguidos de um mesmo endereço antes de ele ser bloqueado na conta. */
const MAX_ATTEMPTS = 5;
/** Teto da conta somando todos os endereços (ataque distribuído). */
const MAX_ACCOUNT_ATTEMPTS = 50;
const LOCK_MINUTES = 15;

export class AuthError extends Error {
  override name = "AuthError";
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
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
  const values = {
    name: input.name.trim(),
    email,
    passwordHash: await hashPassword(input.password),
    role: input.role,
    permissions: input.permissions ?? [],
    mustChangePassword: input.mustChangePassword ?? false,
  };
  const id = await db.transaction(async (tx) => {
    const [created] = await tx.insert(users).values(values).onConflictDoNothing().returning({ id: users.id });
    if (created || input.role === "customer") return created?.id;
    // O e-mail já é de um cliente (que pode ter se cadastrado antes): passa a ser da
    // equipe com a senha nova, sem aproveitar nada do cadastro público.
    const [promoted] = await tx
      .update(users)
      .set({ ...values, emailVerifiedAt: null, failedLoginAttempts: 0, lockedUntil: null })
      .where(and(byEmail(email), eq(users.role, "customer")))
      .returning({ id: users.id });
    if (!promoted) return undefined;
    await tx.delete(sessions).where(eq(sessions.userId, promoted.id));
    await tx.delete(loginAttempts).where(eq(loginAttempts.userId, promoted.id));
    await tx.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, promoted.id));
    return promoted.id;
  });
  if (!id) throw new AuthError("Já existe um usuário com este e-mail.");
  return id;
}

/** Um motivo só: dizer "bloqueado" revelaria quais e-mails são da equipe. */
/** Equipe (painel) e clientes (minha conta) entram por telas separadas. */
export type Audience = "staff" | "customer";

/** Cria a sessão e devolve o token; no banco fica só o hash. */
export async function createSession(
  tx: Pick<Db, "insert" | "delete">,
  userId: number,
  audience: Audience,
  from: { ipAddress?: string | null; userAgent?: string | null },
) {
  const token = randomBytes(32).toString("base64url");
  const hours = audience === "staff" ? SESSION_HOURS : CUSTOMER_SESSION_HOURS;
  await tx.delete(sessions).where(lt(sessions.expiresAt, new Date()));
  await tx.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    ipAddress: from.ipAddress ?? null,
    userAgent: from.userAgent?.slice(0, 300) ?? null,
    expiresAt: new Date(Date.now() + hours * 3_600_000),
  });
  return token;
}

export type LoginResult = { ok: true; token: string } | { ok: false; reason: "invalid" | "code_required" };

const owner = (userId: number) => ({ provider: "totp", name: String(userId) });
const openSecret = (sealed: string, key: string, userId: number) =>
  decryptSecret(JSON.parse(sealed) as SealedSecret, key, owner(userId));
const normalizeRecovery = (code: string) => code.replace(/[\s-]/g, "").toLowerCase();

/** O que gravar para aceitar este código, ou nulo se ele não vale. */
function secondFactor(user: typeof users.$inferSelect, code: string, key: string | undefined) {
  const recovery = hashToken(normalizeRecovery(code));
  if (user.totpRecovery?.includes(recovery)) {
    return { totpRecovery: user.totpRecovery.filter((entry) => entry !== recovery) };
  }
  if (!key) return null;
  let step: number | null = null;
  try {
    step = verifyTotp(openSecret(user.totpSecret!, key, user.id), code.trim(), new Date(), user.totpLastStep);
  } catch {
    // Chave trocada: o segredo não abre. Só um código de recuperação entra.
    console.error(`Segundo fator do usuário ${user.id}: CREDENTIALS_KEY não abre o segredo guardado`);
  }
  return step === null ? null : { totpLastStep: step };
}

/**
 * Conta a tentativa antes de conferir a senha, no próprio banco: tentativas
 * simultâneas não passam do limite. Falso = bloqueado.
 */
function reserveAttempt(db: Db, userId: number, client: string) {
  const until = sql`now() + make_interval(mins => ${LOCK_MINUTES}::integer)`;
  return db.transaction(async (tx) => {
    const [source] = await tx
      .insert(loginAttempts)
      .values({ userId, client, attempts: 1 })
      .onConflictDoUpdate({
        target: [loginAttempts.userId, loginAttempts.client],
        // Um bloqueio vencido recomeça a contagem.
        set: {
          attempts: sql`case when ${loginAttempts.lockedUntil} is null then ${loginAttempts.attempts} + 1 else 1 end`,
          lockedUntil: sql`case when ${loginAttempts.lockedUntil} is null and ${loginAttempts.attempts} + 1 >= ${MAX_ATTEMPTS}
            then ${until} end`,
        },
        setWhere: sql`${loginAttempts.lockedUntil} is null or ${loginAttempts.lockedUntil} <= now()`,
      })
      .returning({ id: loginAttempts.id });
    if (!source) return false;

    const [account] = await tx
      .update(users)
      .set({
        failedLoginAttempts: sql`case when ${users.lockedUntil} is null then ${users.failedLoginAttempts} + 1 else 1 end`,
        lockedUntil: sql`case when ${users.lockedUntil} is null and ${users.failedLoginAttempts} + 1 >= ${MAX_ACCOUNT_ATTEMPTS}
          then ${until} end`,
      })
      .where(and(eq(users.id, userId), sql`(${users.lockedUntil} is null or ${users.lockedUntil} <= now())`))
      .returning({ id: users.id });
    return !!account;
  });
}

export async function login(
  db: Db,
  input: {
    email: string;
    password: string;
    audience?: Audience;
    /** Código do aplicativo ou de recuperação, para quem ligou o segundo fator. */
    code?: string | undefined;
    /** `CREDENTIALS_KEY`, que abre o segredo guardado. */
    secretKey?: string | undefined;
    ipAddress?: string | null;
    userAgent?: string | null;
  },
): Promise<LoginResult> {
  const audience = input.audience ?? "staff";
  const [user] = await db.select().from(users).where(byEmail(input.email));
  const belongs =
    !!user && (audience === "staff" ? user.role !== "customer" : user.role === "customer" && !!user.emailVerifiedAt);
  if (!user || !belongs) {
    await verifyPassword(input.password, await (decoy ??= hashPassword("senha de comparacao")));
    return { ok: false, reason: "invalid" };
  }
  const client = input.ipAddress ?? "desconhecido";
  const allowed = await reserveAttempt(db, user.id, client);
  // Confere a senha mesmo bloqueado, para a resposta demorar o mesmo.
  const matches = await verifyPassword(input.password, user.passwordHash);
  if (!allowed || !matches) return { ok: false, reason: "invalid" };

  // Só depois da senha certa: antes, pedir o código revelaria quem o usa.
  let factor: ReturnType<typeof secondFactor> = null;
  if (user.totpEnabledAt) {
    if (!input.code?.trim()) return { ok: false, reason: "code_required" };
    factor = secondFactor(user, input.code, input.secretKey);
    if (!factor) return { ok: false, reason: "invalid" };
  }

  const token = await db.transaction(async (tx) => {
    // Só abre a sessão se a senha conferida ainda é a atual. A linha fica travada,
    // então uma troca simultânea espera e apaga a sessão criada aqui.
    const [unchanged] = await tx
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, ...factor })
      // O código só vale uma vez, mesmo em dois logins simultâneos.
      .where(
        and(
          eq(users.id, user.id),
          eq(users.passwordHash, user.passwordHash),
          factor && "totpLastStep" in factor
            ? sql`(${users.totpLastStep} is null or ${users.totpLastStep} < ${factor.totpLastStep})`
            : factor
              ? sql`${users.totpRecovery} @> array[${hashToken(normalizeRecovery(input.code!))}]`
              : undefined,
        ),
      )
      .returning({ id: users.id });
    if (!unchanged) return null;
    await tx.delete(loginAttempts).where(and(eq(loginAttempts.userId, user.id), eq(loginAttempts.client, client)));
    return createSession(tx, user.id, audience, input);
  });
  return token ? { ok: true, token } : { ok: false, reason: "invalid" };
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
      // Quem perdeu o celular volta a entrar; o segundo fator é ligado de novo depois.
      .set({
        passwordHash,
        mustChangePassword: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpSecret: null,
        totpEnabledAt: null,
        totpLastStep: null,
        totpRecovery: null,
      })
      .where(byEmail(email))
      .returning({ id: users.id });
    if (!user) throw new AuthError("Usuário não encontrado.");
    await tx.delete(loginAttempts).where(eq(loginAttempts.userId, user.id));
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
      .set({
        role: access.role,
        permissions: access.role === "store_staff" ? permissions : [],
        // Quem sai da equipe só entra como cliente depois de confirmar o e-mail: a senha atual não vale lá.
        ...(access.role === "customer" ? { emailVerifiedAt: null } : {}),
      })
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

// ---------------------------------------------------------------- segundo fator

export async function totpEnabled(db: Db, userId: number) {
  const [user] = await db.select({ at: users.totpEnabledAt }).from(users).where(eq(users.id, userId));
  return !!user?.at;
}

/** Sorteia e guarda (cifrado) um segredo ainda sem efeito. Devolve para mostrar na tela. */
export async function startTotp(db: Db, userId: number, key: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || user.totpEnabledAt) throw new AuthError("O segundo fator já está ligado.");
  // Repetir a tela não troca o segredo que a pessoa já cadastrou no aplicativo.
  if (user.totpSecret) return openSecret(user.totpSecret, key, userId);
  const secret = newTotpSecret();
  await db
    .update(users)
    .set({ totpSecret: JSON.stringify(encryptSecret(secret, key, owner(userId))) })
    .where(eq(users.id, userId));
  return secret;
}

/** Liga depois de um código certo e devolve os códigos de recuperação, mostrados uma vez. */
export async function confirmTotp(db: Db, userId: number, code: string, key: string, keepToken?: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user?.totpSecret || user.totpEnabledAt) throw new AuthError("Comece a ativação de novo.");
  const step = verifyTotp(openSecret(user.totpSecret, key, userId), code.trim(), new Date(), null);
  if (step === null) throw new AuthError("Código incorreto. Confira o relógio do celular.");
  const recovery = Array.from({ length: 8 }, () => randomBytes(5).toString("hex"));
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ totpEnabledAt: new Date(), totpLastStep: step, totpRecovery: recovery.map(hashToken) })
      .where(eq(users.id, userId));
    // Quem já estava logado (inclusive um invasor) precisa passar pelo segundo fator.
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.tokenHash, hashToken(keepToken ?? ""))));
  });
  return recovery;
}

export async function disableTotp(db: Db, userId: number, password: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw new AuthError("A senha não confere.");
  await db
    .update(users)
    .set({ totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecovery: null })
    .where(eq(users.id, userId));
}
