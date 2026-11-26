import { sql } from "drizzle-orm";
import { boolean, check, index, inet, integer, jsonb, pgEnum, pgTable, text, unique } from "drizzle-orm/pg-core";
import { id, instant, ref, timestamps } from "./_shared";

/** Configuração da loja (tema, contato, frete, regras de corte). */
export const storeSettings = pgTable("store_settings", {
  id: id(),
  key: text().notNull().unique(),
  value: jsonb().notNull(),
  ...timestamps,
});

export const webhookStatus = pgEnum("webhook_status", ["received", "processed", "ignored", "failed"]);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: text().notNull(),
    /** Identificador da notificação (não do pagamento: o mesmo pagamento notifica várias vezes). */
    eventKey: text().notNull(),
    topic: text(),
    resourceId: text(),
    requestId: text(),
    signatureValid: boolean().notNull(),
    payload: jsonb().notNull(),
    status: webhookStatus().notNull().default("received"),
    attempts: integer().notNull().default(0),
    error: text(),
    processedAt: instant(),
    ...timestamps,
  },
  (t) => [
    unique("webhook_events_provider_event_unique").on(t.provider, t.eventKey),
    index("webhook_events_status_idx").on(t.status, t.createdAt),
    check("webhook_events_attempts_positive", sql`${t.attempts} >= 0`),
  ],
);

/** Somente inclusão. `actorUserId` não tem FK para o histórico sobreviver à exclusão do usuário. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorUserId: ref(),
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: text(),
    data: jsonb(),
    ipAddress: inet(),
    ...timestamps,
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entityType, t.entityId),
    index("audit_log_created_at_idx").on(t.createdAt),
  ],
);

/** Segredos de integração cifrados com AES-256-GCM usando CREDENTIALS_KEY. */
export const credentials = pgTable(
  "credentials",
  {
    id: id(),
    provider: text().notNull(),
    name: text().notNull(),
    /** base64 */
    ciphertext: text().notNull(),
    /** base64 */
    iv: text().notNull(),
    /** base64 */
    authTag: text().notNull(),
    keyVersion: integer().notNull().default(1),
    ...timestamps,
  },
  (t) => [unique("credentials_provider_name_unique").on(t.provider, t.name)],
);
