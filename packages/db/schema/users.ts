import { sql } from "drizzle-orm";
import { boolean, char, check, index, inet, integer, pgEnum, pgTable, text, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { id, instant, ref, timestamps } from "./_shared";

/** platform_admin = equipe da plataforma (tema, credenciais, integrações). */
export const userRole = pgEnum("user_role", ["customer", "store_staff", "store_admin", "platform_admin"]);

export const users = pgTable(
  "users",
  {
    id: id(),
    name: text().notNull(),
    email: text().notNull(),
    phone: text(),
    cpf: char({ length: 11 }).unique(),
    passwordHash: text().notNull(),
    role: userRole().notNull().default("customer"),
    /** Permissões finas para store_staff, ex.: catalog.manage. */
    permissions: text().array().notNull().default(sql`'{}'::text[]`),
    mustChangePassword: boolean().notNull().default(false),
    failedLoginAttempts: integer().notNull().default(0),
    lockedUntil: instant(),
    /** Segundo fator: segredo cifrado; só vale depois de confirmado. */
    totpSecret: text(),
    totpEnabledAt: instant(),
    totpLastStep: integer(),
    /** Hashes dos códigos de recuperação ainda não usados. */
    totpRecovery: text().array(),
    emailVerifiedAt: instant(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("users_email_lower_unique").on(sql`lower(${t.email})`),
    check("users_cpf_digits", sql`${t.cpf} ~ '^[0-9]{11}$'`),
    check("users_failed_login_attempts_positive", sql`${t.failedLoginAttempts} >= 0`),
  ],
);

export const addresses = pgTable(
  "addresses",
  {
    id: id(),
    /** Nulo enquanto o pedido é de convidado. */
    userId: ref().references(() => users.id, { onDelete: "cascade" }),
    zipCode: char({ length: 8 }).notNull(),
    street: text().notNull(),
    number: text().notNull(),
    complement: text(),
    district: text().notNull(),
    city: text().notNull(),
    state: char({ length: 2 }).notNull(),
    country: char({ length: 2 }).notNull().default("BR"),
    ...timestamps,
  },
  (t) => [
    index("addresses_user_id_idx").on(t.userId),
    check("addresses_zip_code_digits", sql`${t.zipCode} ~ '^[0-9]{8}$'`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    /** Hash do token; o token em claro só existe no cookie. */
    tokenHash: text().notNull().unique(),
    userId: ref().notNull().references(() => users.id, { onDelete: "cascade" }),
    ipAddress: inet(),
    userAgent: text(),
    expiresAt: instant().notNull(),
    lastSeenAt: instant(),
    ...timestamps,
  },
  (t) => [
    index("sessions_user_id_idx").on(t.userId),
    index("sessions_expires_at_idx").on(t.expiresAt),
  ],
);

/**
 * Erros de login por conta e endereço de origem: quem erra de um lugar não
 * bloqueia quem entra de outro. O teto da conta inteira fica em `users`.
 */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: "cascade" }),
    client: text().notNull(),
    attempts: integer().notNull().default(0),
    lockedUntil: instant(),
    ...timestamps,
  },
  (t) => [unique("login_attempts_user_client_unique").on(t.userId, t.client)],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: id(),
    userId: ref().notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text().notNull().unique(),
    expiresAt: instant().notNull(),
    usedAt: instant(),
    ...timestamps,
  },
  (t) => [index("password_reset_tokens_user_id_idx").on(t.userId)],
);
