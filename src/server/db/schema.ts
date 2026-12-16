import type { Scenario, ScenarioFindings } from "@/lib/prepkit/scenarios";
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const registryTimestamps = {
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
};

const namedRegistryColumns = () => ({
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nameKey: text("name_key").notNull().unique(),
  sortOrder: integer("sort_order").notNull().default(0),
  ...registryTimestamps,
});

export const categories = pgTable(
  "prepkit_categories",
  {
    ...namedRegistryColumns(),
    parentId: text("parent_id").references((): AnyPgColumn => categories.id, {
      onDelete: "restrict",
    }),
    descriptionKey: text("description_key").notNull(),
  },
  (t) => [index("prepkit_categories_parent_idx").on(t.parentId)],
);

export const topics = pgTable("prepkit_topics", namedRegistryColumns());
export const roles = pgTable("prepkit_roles", namedRegistryColumns());
export const languages = pgTable("prepkit_languages", namedRegistryColumns());
export const difficultyLevels = pgTable(
  "prepkit_difficulty_levels",
  namedRegistryColumns(),
);

export const listingTypes = pgTable(
  "prepkit_listing_types",
  namedRegistryColumns(),
  (t) => [
    check(
      "prepkit_listing_types_id_check",
      sql`${t.id} in ('resource','course','book','repo','tool','community','newsletter','youtube','jobboard','unknown')`,
    ),
  ],
);

export const licenses = pgTable(
  "prepkit_licenses",
  {
    id: text("id").primaryKey(),
    spdxId: text("spdx_id").notNull().unique(),
    displayName: text("display_name").notNull(),
    licenseUrl: text("license_url").notNull(),
    attributionTemplate: text("attribution_template").notNull(),
    shareAlike: boolean("share_alike").notNull(),
    embeddable: boolean("embeddable").notNull(),
    noticeText: text("notice_text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check(
      "prepkit_licenses_share_alike_embeddable_check",
      sql`not ${t.shareAlike} or ${t.embeddable}`,
    ),
  ],
);

export const sourceRepositories = pgTable(
  "prepkit_source_repositories",
  {
    id: text("id").primaryKey(),
    repositoryUrl: text("repository_url").notNull().unique(),
    ownerName: text("owner_name").notNull().unique(),
    defaultBranch: text("default_branch").notNull(),
    licenseId: text("license_id")
      .notNull()
      .references(() => licenses.id, { onDelete: "restrict" }),
    classification: text("classification").notNull(),
    syncCadence: text("sync_cadence").notNull(),
    lastVerifiedLicenseCommit: text("last_verified_license_commit").notNull(),
    notes: text("notes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check(
      "prepkit_source_repositories_classification_check",
      sql`${t.classification} in ('EMBED_WITH_ATTRIBUTION','SHARE_ALIKE_SECTION','LINK_ONLY','UNVERIFIED_BLOCKED')`,
    ),
  ],
);

export const slugRedirects = pgTable(
  "prepkit_slug_redirects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    registryType: text("registry_type").notNull(),
    entityId: text("entity_id").notNull(),
    fromSlug: text("from_slug").notNull(),
    toSlug: text("to_slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("prepkit_slug_redirects_source_uniq").on(
      t.registryType,
      t.fromSlug,
    ),
    check(
      "prepkit_slug_redirects_changed_check",
      sql`${t.fromSlug} <> ${t.toSlug}`,
    ),
  ],
);

export const registrySeedVersions = pgTable("prepkit_registry_seed_versions", {
  seedName: text("seed_name").primaryKey(),
  version: text("version").notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * INVARIANTS shared across this file:
 *   - Money is stored as `bigint` cents (NEVER float / numeric). Convert at
 *     the presentation layer.
 *   - Columns ending in `*Encrypted` belong to unused tables. They hold
 *     ciphertext, never plaintext.
 *   - Every user-owned row carries a `userId` FK with `onDelete: "cascade"`
 *     and is indexed by `userId` for fast per-user scoping. Queries MUST
 *     filter by `userId` to prevent IDOR.
 *   - Enum-like text columns (`status`, `classification`, `type`, …) store
 *     the raw machine value. Translated display labels live in
 *     `messages/<locale>.json` and are looked up at the presentation layer.
 *     Never store English display text in the DB.
 */

/**
 * `users` is managed by better-auth (Drizzle adapter).
 * Mirror only the columns your app reads/writes directly; never create
 * a second source of truth for auth-owned rows.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name"),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    // Authorization role. "user" for everyone; "superadmin" gates /superadmin.
    // Exposed on the better-auth session via `additionalFields` (see auth.ts).
    role: text("role").notNull().default("user"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index().on(t.email),
    // Prompt 71 P4.2: case-insensitive email prefix search in the admin
    // users console (`lower(email) like 'prefix%'`).
    index("prepkit_users_email_lower_prefix_idx").using(
      "btree",
      sql`lower(${t.email}) text_pattern_ops`,
    ),
  ],
);

/**
 * better-auth core tables (`session`, `account`, `verification`). Managed
 * entirely by the better-auth Drizzle adapter — the app never writes these
 * directly. The JS property keys MUST match better-auth's model field names
 * (e.g. `userId`, `expiresAt`, `ipAddress`), since the adapter resolves
 * columns by JS key, not by SQL name. `id` columns are uuid + DB default to
 * match `users.id`; better-auth is configured with `generateId: false` so
 * Postgres fills them via `gen_random_uuid()`.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    // Hashed credential for the email+password flow; null for OAuth/magic-link.
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index().on(t.identifier)],
);

// ── Unused tables ───────────────────────────────────────────────────────────
// Everything from here to the PrepKit members section belongs to an earlier
// product (QuickStub). No code reads or writes these tables. They stay so that
// existing databases keep migrating; never reuse them for PrepKit data.

export const claimTokens = pgTable(
  "claim_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull(),
    email: text("email").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("claim_tokens_token_hash_uniq").on(t.tokenHash),
    index().on(t.email),
    index().on(t.expiresAt),
  ],
);

export const payerProfiles = pgTable(
  "payer_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // employer | client | self | entity
    legalName: text("legal_name").notNull(),
    address: text("address"),
    einEncrypted: text("ein_encrypted"),
    abnEncrypted: text("abn_encrypted"),
    logoUrl: text("logo_url"),
    country: text("country").notNull(), // ISO 3166-1 alpha-2
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const payeeProfiles = pgTable(
  "payee_profiles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    address: text("address"),
    ssnLast4Encrypted: text("ssn_last4_encrypted"),
    employeeId: text("employee_id"),
    classification: text("classification").notNull(), // w2 | 1099 | owner
    country: text("country").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index().on(t.userId)],
);

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    payerProfileId: uuid("payer_profile_id")
      .notNull()
      .references(() => payerProfiles.id, { onDelete: "restrict" }),
    payeeProfileId: uuid("payee_profile_id")
      .notNull()
      .references(() => payeeProfiles.id, { onDelete: "restrict" }),
    templateId: uuid("template_id")
      .notNull()
      .references(() => templates.id, { onDelete: "restrict" }),
    jurisdiction: text("jurisdiction").notNull(), // US, US-CA, UK, CA, AU, …
    payPeriodType: text("pay_period_type").notNull(), // weekly | biweekly | semimonthly | monthly
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    payDate: timestamp("pay_date", { withTimezone: true }).notNull(),
    currency: text("currency").notNull(), // ISO 4217
    locale: text("locale").notNull().default("en"),
    status: text("status").notNull().default("preview"), // preview | paid
    watermarked: boolean("watermarked").notNull().default(true),
    label: text("label"),
    pdfStorageKey: text("pdf_storage_key"),
    pdfRenderedAt: timestamp("pdf_rendered_at", { withTimezone: true }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index().on(t.userId),
    index().on(t.payerProfileId),
    index().on(t.payeeProfileId),
    index().on(t.templateId),
    index().on(t.orderId),
    index("documents_user_rendered_idx").on(t.userId, t.pdfRenderedAt),
  ],
);

export const documentLines = pgTable(
  "document_lines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // earning | deduction | tax | info
    label: text("label").notNull(),
    rateCents: bigint("rate_cents", { mode: "number" }),
    hours: numeric("hours", { precision: 10, scale: 2 }),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    ytdAmountCents: bigint("ytd_amount_cents", { mode: "number" }),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index().on(t.documentId)],
);

export const payHistory = pgTable(
  "pay_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    payeeProfileId: uuid("payee_profile_id")
      .notNull()
      .references(() => payeeProfiles.id, { onDelete: "cascade" }),
    year: integer("year").notNull(),
    grossCents: bigint("gross_cents", { mode: "number" }).notNull().default(0),
    netCents: bigint("net_cents", { mode: "number" }).notNull().default(0),
    federalTaxCents: bigint("federal_tax_cents", { mode: "number" })
      .notNull()
      .default(0),
    stateTaxCents: bigint("state_tax_cents", { mode: "number" })
      .notNull()
      .default(0),
    socialSecurityCents: bigint("social_security_cents", { mode: "number" })
      .notNull()
      .default(0),
    medicareCents: bigint("medicare_cents", { mode: "number" })
      .notNull()
      .default(0),
    otherTaxCents: bigint("other_tax_cents", { mode: "number" })
      .notNull()
      .default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index().on(t.userId),
    index("pay_history_user_payee_year_idx").on(
      t.userId,
      t.payeeProfileId,
      t.year,
    ),
  ],
);

export const templates = pgTable("templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: text("key").notNull().unique(), // stable string id e.g. "us-classic-v1"
  name: text("name").notNull(),
  jurisdiction: text("jurisdiction").notNull(),
  type: text("type").notNull(),
  version: integer("version").notNull().default(1),
  schemaJson: jsonb("schema_json").notNull(),
});

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    polarCheckoutId: text("polar_checkout_id").notNull(),
    dedupKey: text("dedup_key"),
    polarCheckoutUrl: text("polar_checkout_url"),
    polarOrderId: text("polar_order_id"),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    status: text("status").notNull(), // pending | paid | refunded | failed
    productType: text("product_type").notNull(), // single | pack3 | pack10 | subscription
    quantity: integer("quantity").notNull().default(1),
    locale: text("locale").notNull().default("en"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index().on(t.userId),
    index().on(t.polarCheckoutId),
    uniqueIndex("orders_dedup_key_uniq")
      .on(t.dedupKey)
      .where(sql`${t.dedupKey} IS NOT NULL`),
  ],
);

export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull(), // credits | subscription
    creditsRemaining: integer("credits_remaining"),
    rendersUsed: integer("renders_used").notNull().default(0),
    periodStart: timestamp("period_start", { withTimezone: true }),
    periodEnd: timestamp("period_end", { withTimezone: true }),
  },
  (t) => [
    index().on(t.userId),
    index().on(t.orderId),
    index("entitlements_period_idx").on(t.userId, t.type, t.periodEnd),
  ],
);

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    polarSubscriptionId: text("polar_subscription_id").notNull(),
    status: text("status").notNull(), // active | canceled | past_due | …
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    plan: text("plan").notNull(),
  },
  (t) => [
    index().on(t.userId),
    uniqueIndex("subscriptions_polar_id_uniq").on(t.polarSubscriptionId),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    providerEventId: text("provider_event_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("webhook_events_provider_event_id_uniq").on(t.providerEventId),
  ],
);

export const guestStubs = pgTable(
  "guest_stubs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    token: text("token").notNull().unique(),
    productType: text("product_type").notNull(), // single | pack3 | pack10 | subscription
    model: jsonb("model").notNull(),
    attestedAt: text("attested_at"),
    locale: text("locale").notNull().default("en"),
    email: text("email"),
    status: text("status").notNull().default("pending"), // pending | paid
    pdfStorageKey: text("pdf_storage_key"),
    orderId: uuid("order_id").references(() => orders.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    documentId: uuid("document_id").references(() => documents.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("guest_stubs_token_uniq").on(t.token),
    index().on(t.userId),
  ],
);

// ── PrepKit members, roles, and entitlements (prompt 11) ────────────────────
//
// These tables are PrepKit-owned and deliberately separate from the
// unused tables above. Nothing here reads or writes those tables.

/**
 * PrepKit role per member. A missing row means `user`. Only an operator writes
 * a row (docs/self-hosting.md); no API or client payload can set one.
 */
export const memberRoles = pgTable(
  "prepkit_member_roles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("user"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check(
      "prepkit_member_roles_role_check",
      sql`${t.role} in ('user','moderator','admin')`,
    ),
  ],
);

/**
 * Append-only evidence for every role change. There is no foreign key so the
 * evidence survives account deletion; a database trigger rejects UPDATE and
 * DELETE. `idempotencyKey` makes a retried change a no-op.
 */
export const roleAuditEvents = pgTable(
  "prepkit_role_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    targetUserId: uuid("target_user_id").notNull(),
    actorUserId: uuid("actor_user_id").notNull(),
    actorKind: text("actor_kind").notNull(),
    fromRole: text("from_role").notNull(),
    toRole: text("to_role").notNull(),
    reason: text("reason").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("prepkit_role_audit_events_idem_uniq").on(
      t.actorUserId,
      t.idempotencyKey,
    ),
    index("prepkit_role_audit_events_target_idx").on(t.targetUserId),
    check(
      "prepkit_role_audit_events_actor_kind_check",
      sql`${t.actorKind} in ('admin','superadmin_break_glass')`,
    ),
    check(
      "prepkit_role_audit_events_roles_check",
      sql`${t.fromRole} in ('user','moderator','admin') and ${t.toRole} in ('user','moderator','admin')`,
    ),
  ],
);

/**
 * Prompt 71 P3.3/P4.4: append-only evidence for admin console actions that
 * are not role changes (role changes keep `prepkit_role_audit_events`): an
 * orders CSV export, a sign-out-everywhere, a suspension, its lifting, and an
 * account deletion. No foreign key, so the record survives the member's
 * deletion; a trigger rejects UPDATE and DELETE. `payload` holds counts,
 * filters and ids only, never an email, a name or content. `requestId` is the
 * idempotency key: a retried action is a no-op.
 */
export const adminAuditEvents = pgTable(
  "prepkit_admin_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").notNull(),
    targetUserId: uuid("target_user_id"),
    action: text("action").notNull(),
    requestId: text("request_id").notNull(),
    reason: text("reason"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_admin_audit_request_uniq").on(
      t.actorUserId,
      t.action,
      t.requestId,
    ),
    index("prepkit_admin_audit_target_idx").on(t.targetUserId, t.createdAt),
    index("prepkit_admin_audit_created_idx").on(t.createdAt),
    check(
      "prepkit_admin_audit_action_check",
      sql`${t.action} in ('orders_exported','sessions_revoked','member_suspended','member_unsuspended','member_deleted')`,
    ),
    check(
      "prepkit_admin_audit_request_check",
      sql`length(${t.requestId}) between 8 and 120`,
    ),
    check(
      "prepkit_admin_audit_reason_check",
      sql`${t.reason} is null or length(${t.reason}) between 3 and 500`,
    ),
  ],
);

/**
 * Prompt 71 P4.4: PrepKit-owned account suspension (better-auth has no admin
 * ban plugin here). One row per suspension; it is active while `liftedAt` is
 * null, and at most one active row exists per member. The session resolver,
 * the tRPC context and sign-in all refuse a suspended member. Suspension never
 * cancels a Polar subscription. No foreign key: the record is audit evidence.
 */
export const memberSuspensions = pgTable(
  "prepkit_member_suspensions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    suspendedBy: uuid("suspended_by").notNull(),
    reason: text("reason").notNull(),
    suspendedAt: timestamp("suspended_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    liftedAt: timestamp("lifted_at", { withTimezone: true }),
    liftedBy: uuid("lifted_by"),
    liftReason: text("lift_reason"),
  },
  (t) => [
    uniqueIndex("prepkit_member_suspensions_active_uniq")
      .on(t.userId)
      .where(sql`${t.liftedAt} is null`),
    index("prepkit_member_suspensions_user_idx").on(t.userId, t.suspendedAt),
    check(
      "prepkit_member_suspensions_reason_check",
      sql`length(${t.reason}) between 3 and 500 and (${t.liftReason} is null or length(${t.liftReason}) between 3 and 500)`,
    ),
    check(
      "prepkit_member_suspensions_lift_check",
      sql`(${t.liftedAt} is null) = (${t.liftedBy} is null) and (${t.liftedAt} is null) = (${t.liftReason} is null)`,
    ),
  ],
);

export type AdminAuditEvent = typeof adminAuditEvents.$inferSelect;
export type MemberSuspension = typeof memberSuspensions.$inferSelect;

/**
 * Prompt 71 P5.1: first-party visitor counter for public pages (ported from
 * Pulsy `visitor_session` / `visitor_day`). Nothing identifying is stored: no
 * address, user agent, query, fragment, cookie or device id. A visit is a
 * server-generated row written for the first pageview whose referrer is
 * empty or cross-origin. Every aggregate reads the multi-grain day rollup;
 * only "recent visits" reads the visit rows. Both are pruned after
 * `PREPKIT_VISITOR_RETENTION_DAYS`.
 */
export const visitorSessions = pgTable(
  "prepkit_visitor_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** UTC day the visit is counted on. */
    day: date("day", { mode: "string" }).notNull(),
    country: text("country").notNull().default(""),
    source: text("source").notNull().default(""),
    medium: text("medium").notNull().default(""),
    campaign: text("campaign").notNull().default(""),
    content: text("content").notNull().default(""),
    referrer: text("referrer").notNull().default(""),
    landingPath: text("landing_path").notNull(),
  },
  (t) => [
    index("prepkit_visitor_sessions_started_idx").on(t.startedAt),
    index("prepkit_visitor_sessions_day_idx").on(t.day),
  ],
);

export const VISITOR_DAY_KINDS = [
  "total",
  "tagged",
  "country",
  "source",
  "campaign",
  "path",
] as const;
export type VisitorDayKind = (typeof VISITOR_DAY_KINDS)[number];

/**
 * Additive daily rollup, one row per grain and key; unused key columns are
 * `''`, never NULL, so the key is unique. Grains: `total` (day), `tagged`
 * (day, tagged visits), `country`, `source`, `campaign` (source, medium,
 * campaign, content; tagged only) and `path` (landing and viewed pages).
 */
export const visitorDays = pgTable(
  "prepkit_visitor_days",
  {
    kind: text("kind").$type<VisitorDayKind>().notNull(),
    day: date("day", { mode: "string" }).notNull(),
    country: text("country").notNull().default(""),
    source: text("source").notNull().default(""),
    medium: text("medium").notNull().default(""),
    campaign: text("campaign").notNull().default(""),
    content: text("content").notNull().default(""),
    path: text("path").notNull().default(""),
    visits: integer("visits").notNull().default(0),
    pageviews: integer("pageviews").notNull().default(0),
    clicks: integer("clicks").notNull().default(0),
  },
  (t) => [
    // `kind` leads so each grain's day range is one contiguous index range.
    primaryKey({
      name: "prepkit_visitor_days_pkey",
      columns: [
        t.kind,
        t.day,
        t.country,
        t.source,
        t.medium,
        t.campaign,
        t.content,
        t.path,
      ],
    }),
    // Covering read index: summary aggregates are index-only scans.
    index("prepkit_visitor_days_read_idx").on(
      t.kind,
      t.day,
      t.country,
      t.source,
      t.path,
      t.visits,
      t.pageviews,
      t.clicks,
    ),
    check(
      "prepkit_visitor_days_kind_check",
      sql`${t.kind} in ('total','tagged','country','source','campaign','path')`,
    ),
    check(
      "prepkit_visitor_days_counts_check",
      sql`${t.visits} >= 0 and ${t.pageviews} >= 0 and ${t.clicks} >= 0`,
    ),
  ],
);

export type VisitorSession = typeof visitorSessions.$inferSelect;
export type VisitorDay = typeof visitorDays.$inferSelect;

/**
 * PrepKit paid-access projection, one row per member. Prompt 25 writes it from
 * Polar Customer State and paid orders; this prompt only defines the shape
 * and the resolution rules in `src/lib/prepkit/access.ts`. A missing row is
 * the free tier.
 */
export const prepkitEntitlements = pgTable(
  "prepkit_entitlements",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    tier: text("tier").notNull().default("free"),
    status: text("status").notNull(),
    source: text("source").notNull(),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    polarCustomerId: text("polar_customer_id"),
    polarSubscriptionId: text("polar_subscription_id"),
    productId: text("product_id"),
    /**
     * Polar environment of the grant (prompt 62 P0-1); `null` only for a
     * manual grant. A grant from another environment never gives access.
     */
    polarEnvironment: text("polar_environment"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("prepkit_entitlements_polar_customer_idx").on(t.polarCustomerId),
    uniqueIndex("prepkit_entitlements_polar_subscription_uniq").on(
      t.polarSubscriptionId,
    ),
    check(
      "prepkit_entitlements_tier_check",
      sql`${t.tier} in ('free','pro','lifetime')`,
    ),
    check(
      "prepkit_entitlements_status_check",
      sql`${t.status} in ('active','past_due','canceled','revoked','refunded','incomplete','unpaid')`,
    ),
    check(
      "prepkit_entitlements_source_check",
      sql`${t.source} in ('polar_subscription','polar_order','manual_grant')`,
    ),
    check(
      "prepkit_entitlements_polar_environment_check",
      sql`(${t.source} = 'manual_grant' and ${t.polarEnvironment} is null) or (${t.source} <> 'manual_grant' and ${t.polarEnvironment} is not null and ${t.polarEnvironment} in ('sandbox','production'))`,
    ),
    check(
      "prepkit_entitlements_tier_source_check",
      sql`(${t.tier} <> 'pro' or ${t.source} in ('polar_subscription','manual_grant')) and (${t.tier} <> 'lifetime' or ${t.source} in ('polar_order','manual_grant'))`,
    ),
  ],
);

/**
 * PrepKit billing aggregate (prompt 25). Separate from the unused
 * `orders`, `entitlements`, `subscriptions`, and `webhook_events` ledgers,
 * which this code never reads or writes.
 *
 * `prepkit_subscriptions` is one Polar projection per member, rewritten by
 * Customer State reconciliation. It is a cache for fast gating, never an
 * independent authority: Polar Customer State plus paid orders decide.
 */
export const prepkitSubscriptions = pgTable(
  "prepkit_subscriptions",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    polarCustomerId: text("polar_customer_id"),
    polarSubscriptionId: text("polar_subscription_id"),
    status: text("status").notNull(),
    plan: text("plan"),
    productId: text("product_id"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    lifetime: boolean("lifetime").notNull().default(false),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    lastReconciledAt: timestamp("last_reconciled_at", { withTimezone: true }),
    /** Polar environment this projection was read from (prompt 62 P0-1). */
    polarEnvironment: text("polar_environment").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index("prepkit_subscriptions_polar_customer_idx").on(t.polarCustomerId),
    index("prepkit_subscriptions_polar_subscription_idx").on(
      t.polarSubscriptionId,
    ),
    check(
      "prepkit_subscriptions_status_check",
      sql`${t.status} in ('active','past_due','canceled','revoked','refunded','incomplete','unpaid','none')`,
    ),
    check(
      "prepkit_subscriptions_polar_environment_check",
      sql`${t.polarEnvironment} in ('sandbox','production')`,
    ),
    check(
      "prepkit_subscriptions_plan_check",
      sql`${t.plan} is null or ${t.plan} in ('monthly','lifetime')`,
    ),
    check(
      "prepkit_subscriptions_lifetime_plan_check",
      sql`${t.lifetime} = (${t.plan} is not distinct from 'lifetime')`,
    ),
  ],
);

/**
 * Append-only purchase record. Each row is one observed state of one Polar
 * order (`paid`, `refunded`, `partially_refunded`, `void`); a refund appends
 * a new row instead of editing the paid one. A trigger in the migration
 * rejects UPDATE and DELETE. There is no user foreign key, so the purchase
 * evidence survives account deletion.
 */
export const prepkitOrders = pgTable(
  "prepkit_orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    polarOrderId: text("polar_order_id").notNull(),
    polarCustomerId: text("polar_customer_id").notNull(),
    polarSubscriptionId: text("polar_subscription_id"),
    polarCheckoutId: text("polar_checkout_id"),
    productId: text("product_id").notNull(),
    plan: text("plan").notNull(),
    status: text("status").notNull(),
    billingReason: text("billing_reason").notNull(),
    /** Integer minor units, never floating point. */
    totalAmount: integer("total_amount").notNull(),
    refundedAmount: integer("refunded_amount").notNull().default(0),
    currency: text("currency").notNull(),
    /** Webhook id or `reconcile` that produced this observation. */
    observedVia: text("observed_via").notNull(),
    /** Polar environment the order lives in (prompt 62 P0-1). */
    polarEnvironment: text("polar_environment").notNull(),
    observedAt: timestamp("observed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("prepkit_orders_order_status_uniq").on(
      t.polarOrderId,
      t.status,
    ),
    index("prepkit_orders_user_idx").on(t.userId),
    // Prompt 71 P3.2 (EXPLAIN on 100k rows): the payments console reads
    // one environment newest first (keyset) and, for MRR, the latest paid
    // order of each subscription.
    index("prepkit_orders_env_observed_idx").on(
      t.polarEnvironment,
      t.observedAt,
      t.id,
    ),
    index("prepkit_orders_subscription_observed_idx").on(
      t.polarSubscriptionId,
      t.observedAt,
    ),
    // Refund observations are rare: a partial index keeps the refunds
    // figure off a full scan.
    index("prepkit_orders_refunds_idx")
      .on(t.polarEnvironment, t.polarOrderId, t.observedAt)
      .where(sql`${t.status} in ('refunded', 'partially_refunded')`),
    check(
      "prepkit_orders_status_check",
      sql`${t.status} in ('paid','refunded','partially_refunded','void')`,
    ),
    check(
      "prepkit_orders_polar_environment_check",
      sql`${t.polarEnvironment} in ('sandbox','production')`,
    ),
    check(
      "prepkit_orders_plan_check",
      sql`${t.plan} in ('monthly','lifetime')`,
    ),
    check(
      "prepkit_orders_amount_check",
      sql`${t.totalAmount} >= 0 and ${t.refundedAmount} >= 0`,
    ),
  ],
);

/**
 * PrepKit webhook inbox keyed by the Standard Webhooks `webhook-id`. Stores
 * only a sanitized summary (ids, type, status), never the raw payload, the
 * customer's email or address, or the signing secret. A delivery counts as
 * handled only once `status` reaches `processed` or `ignored`; a `failed`
 * row is retried by Polar's redelivery.
 */
export const prepkitWebhookEvents = pgTable(
  "prepkit_webhook_events",
  {
    eventId: text("event_id").primaryKey(),
    type: text("type").notNull(),
    status: text("status").notNull(),
    userId: uuid("user_id"),
    polarCustomerId: text("polar_customer_id"),
    /** SHA-256 of the `webhook-signature` header, for audit only. */
    signatureSha256: text("signature_sha256").notNull(),
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
    eventTimestamp: timestamp("event_timestamp", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(1),
    lastError: text("last_error"),
    receivedAt: timestamp("received_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    /** `POLAR_SERVER` of the runtime that received it (prompt 62 P0-1). */
    polarEnvironment: text("polar_environment").notNull(),
  },
  (t) => [
    index("prepkit_webhook_events_user_idx").on(t.userId),
    index("prepkit_webhook_events_received_idx").on(t.receivedAt),
    // Prompt 71 P3.2: webhook health reads one environment by time.
    index("prepkit_webhook_events_env_received_idx").on(
      t.polarEnvironment,
      t.receivedAt,
    ),
    check(
      "prepkit_webhook_events_polar_environment_check",
      sql`${t.polarEnvironment} in ('sandbox','production')`,
    ),
    check(
      "prepkit_webhook_events_status_check",
      sql`${t.status} in ('received','processed','ignored','failed')`,
    ),
  ],
);

// ── Relations ────────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  payerProfiles: many(payerProfiles),
  payeeProfiles: many(payeeProfiles),
  documents: many(documents),
  payHistory: many(payHistory),
  orders: many(orders),
  entitlements: many(entitlements),
  subscriptions: many(subscriptions),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const payerProfilesRelations = relations(
  payerProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [payerProfiles.userId],
      references: [users.id],
    }),
    documents: many(documents),
  }),
);

export const payeeProfilesRelations = relations(
  payeeProfiles,
  ({ one, many }) => ({
    user: one(users, {
      fields: [payeeProfiles.userId],
      references: [users.id],
    }),
    documents: many(documents),
    payHistory: many(payHistory),
  }),
);

export const documentsRelations = relations(documents, ({ one, many }) => ({
  user: one(users, { fields: [documents.userId], references: [users.id] }),
  payerProfile: one(payerProfiles, {
    fields: [documents.payerProfileId],
    references: [payerProfiles.id],
  }),
  payeeProfile: one(payeeProfiles, {
    fields: [documents.payeeProfileId],
    references: [payeeProfiles.id],
  }),
  template: one(templates, {
    fields: [documents.templateId],
    references: [templates.id],
  }),
  order: one(orders, {
    fields: [documents.orderId],
    references: [orders.id],
  }),
  lines: many(documentLines),
}));

export const documentLinesRelations = relations(documentLines, ({ one }) => ({
  document: one(documents, {
    fields: [documentLines.documentId],
    references: [documents.id],
  }),
}));

export const payHistoryRelations = relations(payHistory, ({ one }) => ({
  user: one(users, { fields: [payHistory.userId], references: [users.id] }),
  payeeProfile: one(payeeProfiles, {
    fields: [payHistory.payeeProfileId],
    references: [payeeProfiles.id],
  }),
}));

export const templatesRelations = relations(templates, ({ many }) => ({
  documents: many(documents),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  entitlements: many(entitlements),
  documents: many(documents),
}));

export const entitlementsRelations = relations(entitlements, ({ one }) => ({
  user: one(users, { fields: [entitlements.userId], references: [users.id] }),
  order: one(orders, {
    fields: [entitlements.orderId],
    references: [orders.id],
  }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, { fields: [subscriptions.userId], references: [users.id] }),
}));

// ── Inferred types ───────────────────────────────────────────────────────────

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Session = typeof sessions.$inferSelect;
export type NewSession = typeof sessions.$inferInsert;

export type Account = typeof accounts.$inferSelect;
export type NewAccount = typeof accounts.$inferInsert;

export type Verification = typeof verifications.$inferSelect;
export type NewVerification = typeof verifications.$inferInsert;

export type ClaimToken = typeof claimTokens.$inferSelect;
export type NewClaimToken = typeof claimTokens.$inferInsert;

export type PayerProfile = typeof payerProfiles.$inferSelect;
export type NewPayerProfile = typeof payerProfiles.$inferInsert;

export type PayeeProfile = typeof payeeProfiles.$inferSelect;
export type NewPayeeProfile = typeof payeeProfiles.$inferInsert;

export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;

export type DocumentLine = typeof documentLines.$inferSelect;
export type NewDocumentLine = typeof documentLines.$inferInsert;

export type PayHistory = typeof payHistory.$inferSelect;
export type NewPayHistory = typeof payHistory.$inferInsert;

export type Template = typeof templates.$inferSelect;
export type NewTemplate = typeof templates.$inferInsert;

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;

export type Entitlement = typeof entitlements.$inferSelect;
export type NewEntitlement = typeof entitlements.$inferInsert;

export type Subscription = typeof subscriptions.$inferSelect;
export type NewSubscription = typeof subscriptions.$inferInsert;

export type WebhookEvent = typeof webhookEvents.$inferSelect;
export type NewWebhookEvent = typeof webhookEvents.$inferInsert;

export type GuestStub = typeof guestStubs.$inferSelect;
export type NewGuestStub = typeof guestStubs.$inferInsert;

export type Category = typeof categories.$inferSelect;
export type Topic = typeof topics.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type ProgrammingLanguage = typeof languages.$inferSelect;
export type DifficultyLevel = typeof difficultyLevels.$inferSelect;
export type ListingType = typeof listingTypes.$inferSelect;
export type License = typeof licenses.$inferSelect;
export type SourceRepository = typeof sourceRepositories.$inferSelect;
export type SlugRedirect = typeof slugRedirects.$inferSelect;
export type RegistrySeedVersion = typeof registrySeedVersions.$inferSelect;

export type MemberRoleRow = typeof memberRoles.$inferSelect;
export type RoleAuditEvent = typeof roleAuditEvents.$inferSelect;
export type PrepkitEntitlement = typeof prepkitEntitlements.$inferSelect;
export type NewPrepkitEntitlement = typeof prepkitEntitlements.$inferInsert;
export type PrepkitSubscription = typeof prepkitSubscriptions.$inferSelect;
export type NewPrepkitSubscription = typeof prepkitSubscriptions.$inferInsert;
export type PrepkitOrder = typeof prepkitOrders.$inferSelect;
export type NewPrepkitOrder = typeof prepkitOrders.$inferInsert;
export type PrepkitWebhookEvent = typeof prepkitWebhookEvents.$inferSelect;

// PrepKit directory aggregate. Topics are the controlled tag vocabulary.
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
export const listings = pgTable(
  "prepkit_listings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    url: text("url").notNull(),
    type: text("type")
      .notNull()
      .references(() => listingTypes.id),
    difficulty: text("difficulty")
      .notNull()
      .references(() => difficultyLevels.id),
    publisher: text("publisher"),
    priceModel: text("price_model").notNull(),
    priceMinor: integer("price_minor"),
    currency: text("currency"),
    featured: boolean("featured").notNull().default(false),
    sponsored: boolean("sponsored").notNull().default(false),
    disclosure: text("disclosure"),
    // Prompt 39 contract: featured/sponsored placements carry an end date.
    // Public ranking ignores `featured` once it passes.
    promotionEndsAt: timestamp("promotion_ends_at", {
      withTimezone: true,
      precision: 3,
    }),
    submittedBy: uuid("submitted_by").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status")
      .$type<import("@/lib/prepkit/listings").ListingStatus>()
      .notNull()
      .default("pending"),
    upvotes: integer("upvotes").notNull().default(0),
    sourceRepo: text("source_repo").references(() => sourceRepositories.id),
    sourceCommit: text("source_commit"),
    license: text("license").references(() => licenses.id),
    lastSynced: timestamp("last_synced", { withTimezone: true }),
    contentMode: text("content_mode").notNull(),
    attribution: jsonb("attribution")
      .$type<import("@/lib/prepkit/listings").ListingData["attribution"]>()
      .notNull(),
    taxonomyText: text("taxonomy_text").notNull().default(""),
    // Prompt 60: reviewed PrepKit editorial, separate from the licensed
    // description. Written only by the audited editorial service.
    editorial: jsonb("editorial").$type<
      import("@/lib/prepkit/listing-editorial").ListingEditorial | null
    >(),
    editorialSearch: text("editorial_search").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, taxonomy_text), 'B') || setweight(to_tsvector('simple'::regconfig, description), 'C') || setweight(to_tsvector('simple'::regconfig, editorial_search), 'D')`,
    ),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_listings_status_featured_idx").on(t.status, t.featured),
    index("prepkit_listings_source_idx").on(t.sourceRepo, t.sourceCommit),
    index("prepkit_listings_search_idx").using("gin", t.searchVector),
    index("prepkit_listings_title_trgm_idx").using(
      "gin",
      sql`lower(${t.title}) public.gin_trgm_ops`,
    ),
    check(
      "prepkit_listings_status_check",
      sql`${t.status} in ('pending','approved','rejected','retired')`,
    ),
    check(
      "prepkit_listings_slug_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.slug}) <= 80 and ${t.slug} not in ('admin','api','best','interview','roadmap')`,
    ),
    check(
      "prepkit_listings_text_check",
      sql`length(trim(${t.title})) between 1 and 200 and length(trim(${t.description})) between 1 and 2000 and ${t.url} ~ '^https?://' and length(${t.url}) <= 2048`,
    ),
    check(
      "prepkit_listings_money_check",
      sql`${t.priceModel} in ('free','freemium','paid','unknown') and (${t.priceModel} <> 'unknown' or ${t.priceMinor} is null) and ((${t.priceMinor} is null and ${t.currency} is null) or (${t.priceMinor} is not null and ${t.priceMinor} >= 0 and ${t.currency} is not null and ${t.currency} ~ '^[A-Z]{3}$')) and (${t.priceModel} <> 'free' or ${t.priceMinor} is null or ${t.priceMinor} = 0)`,
    ),
    check(
      "prepkit_listings_disclosure_check",
      sql`not ${t.sponsored} or length(trim(${t.disclosure})) > 0 and ${t.disclosure} is not null`,
    ),
    check(
      "prepkit_listings_promotion_check",
      sql`${t.promotionEndsAt} is null or ${t.featured} or ${t.sponsored}`,
    ),
    check(
      "prepkit_listings_counters_check",
      sql`${t.upvotes} >= 0 and ${t.version} > 0`,
    ),
    check(
      "prepkit_listings_editorial_check",
      // 3x prompt 02 (deferred from prompt 60): the stored shape must match
      // `listingEditorial` at its structural boundaries: version 1, a bound
      // source hash, a review timestamp, a known format, all eight locale
      // copies with a summary, one to 24 evidence rows, and non-empty
      // search text. Field-level prose rules stay in the zod schema.
      sql`(${t.editorial} is null and ${t.editorialSearch} = '') or (jsonb_typeof(${t.editorial}) = 'object' and ${t.editorial}->>'version' = '1' and ${t.editorial}->>'sourceContentHash' ~ '^[a-f0-9]{64}$' and ${t.editorial}->>'reviewedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' and ${t.editorial}->>'format' in ('article','guide','cheatsheet','checklist','question-list','lesson','reference','repository') and jsonb_typeof(${t.editorial}->'levels') = 'array' and jsonb_typeof(${t.editorial}->'locales') = 'object' and ${t.editorial}->'locales' ?& array['en','es','fr','de','ar','ru','zh','ja'] and length(trim(coalesce(${t.editorial}#>>'{locales,en,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,es,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,fr,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,de,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,ar,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,ru,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,zh,summary}', ''))) > 0 and length(trim(coalesce(${t.editorial}#>>'{locales,ja,summary}', ''))) > 0 and (case when jsonb_typeof(${t.editorial}->'evidence') = 'array' then jsonb_array_length(${t.editorial}->'evidence') between 1 and 24 else false end) and length(${t.editorialSearch}) between 1 and 4000)`,
    ),
    check(
      "prepkit_listings_provenance_check",
      sql`${t.contentMode} in ('original','derived') and (${t.sourceCommit} is null or ${t.sourceCommit} ~ '^[a-f0-9]{40}$') and (${t.contentMode} <> 'derived' or (${t.sourceCommit} is not null and ${t.lastSynced} is not null))`,
    ),
  ],
);
export const listingCategories = pgTable(
  "prepkit_listing_categories",
  {
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
  },
  (t) => [
    primaryKey({ columns: [t.listingId, t.categoryId] }),
    index("prepkit_listing_categories_category_idx").on(
      t.categoryId,
      t.listingId,
    ),
  ],
);
export const listingTags = pgTable(
  "prepkit_listing_tags",
  {
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
  },
  (t) => [
    primaryKey({ columns: [t.listingId, t.topicId] }),
    index("prepkit_listing_tags_topic_idx").on(t.topicId, t.listingId),
  ],
);
export const listingRoles = pgTable(
  "prepkit_listing_roles",
  {
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id),
  },
  (t) => [
    primaryKey({ columns: [t.listingId, t.roleId] }),
    index("prepkit_listing_roles_role_idx").on(t.roleId, t.listingId),
  ],
);
export const listingLanguages = pgTable(
  "prepkit_listing_languages",
  {
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    languageId: text("language_id")
      .notNull()
      .references(() => languages.id),
  },
  (t) => [
    primaryKey({ columns: [t.listingId, t.languageId] }),
    index("prepkit_listing_languages_language_idx").on(
      t.languageId,
      t.listingId,
    ),
  ],
);
// Revision changes in the same transaction as writes, invalidating all cached projections.
export const listingRevision = pgTable(
  "prepkit_listing_revision",
  {
    id: integer("id").primaryKey(),
    revision: bigint("revision", { mode: "bigint" }).notNull().default(sql`0`),
  },
  (t) => [check("prepkit_listing_revision_singleton", sql`${t.id} = 1`)],
);
export const listingAuditEvents = pgTable(
  "prepkit_listing_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    listingId: uuid("listing_id").notNull(),
    actorUserId: uuid("actor_user_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    reason: text("reason").notNull(),
    version: integer("version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_listing_audit_idempotency_idx").on(
      t.actorUserId,
      t.idempotencyKey,
    ),
    index("prepkit_listing_audit_listing_idx").on(t.listingId),
  ],
);

// PrepKit company-policy and question-bank aggregates. These are global
// editorial records; no unused legacy table is reused.
export const questionPatterns = pgTable(
  "prepkit_question_patterns",
  namedRegistryColumns(),
);

// Prompt 31: reviewed original page copy and explicit public entity selections.
// Entity approval remains owned by listings, questions, companies and roadmaps.
export const directoryPages = pgTable(
  "prepkit_directory_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    family: text("family").notNull(),
    slug: text("slug").notNull(),
    status: text("status").notNull().default("pending"),
    editorial: jsonb("editorial")
      .$type<import("@/lib/prepkit/directory-pages").DirectoryEditorial>()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_directory_pages_path_idx").on(t.family, t.slug),
    check(
      "prepkit_directory_pages_family_check",
      sql`${t.family} in ('best','role','topic','company','language')`,
    ),
    check(
      "prepkit_directory_pages_status_check",
      sql`${t.status} in ('pending','approved','retired')`,
    ),
    check(
      "prepkit_directory_pages_slug_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.slug}) <= 80`,
    ),
  ],
);

export const companies = pgTable(
  "prepkit_companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    logo: jsonb("logo").$type<
      import("@/lib/prepkit/companies").CompanyData["logo"]
    >(),
    interviewProcess: jsonb("interview_process")
      .$type<
        import("@/lib/prepkit/companies").CompanyData["interviewProcess"]
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    allowsAI: text("allows_ai")
      .$type<import("@/lib/prepkit/companies").CompanyData["allowsAI"]>()
      .notNull(),
    aiPolicyNotes: text("ai_policy_notes").notNull(),
    policySourceUrl: text("policy_source_url").notNull(),
    policyEvidence: jsonb("policy_evidence")
      .$type<
        Array<{
          sourceUrl: string;
          sourcePublishedAt: string;
          evidenceStatus: string;
          contentHash: string;
        }>
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    sourcePublishedAt: timestamp("source_published_at", {
      withTimezone: true,
    }).notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
    verifiedBy: uuid("verified_by").references(() => users.id, {
      onDelete: "restrict",
    }),
    verificationStatus: text("verification_status")
      .$type<
        import("@/lib/prepkit/companies").CompanyData["verificationStatus"]
      >()
      .notNull(),
    policyStaleDays: integer("policy_stale_days").notNull().default(90),
    salaries: jsonb("salaries")
      .$type<import("@/lib/prepkit/companies").CompanyData["salaries"]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text("status").notNull().default("pending"),
    searchText: text("search_text").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('simple'::regconfig, name), 'A') || setweight(to_tsvector('simple'::regconfig, search_text), 'B') || setweight(to_tsvector('simple'::regconfig, ai_policy_notes), 'C')`,
    ),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_companies_allows_ai_idx").on(t.allowsAI),
    index("prepkit_companies_search_idx").using("gin", t.searchVector),
    index("prepkit_companies_name_trgm_idx").using(
      "gin",
      sql`lower(${t.name}) public.gin_trgm_ops`,
    ),
    check(
      "prepkit_companies_allows_ai_check",
      sql`${t.allowsAI} in ('yes','some_rounds','no','unknown')`,
    ),
    check(
      "prepkit_companies_verification_check",
      sql`${t.verificationStatus} in ('verified','secondhand','unverified')`,
    ),
    check(
      "prepkit_companies_status_check",
      sql`${t.status} in ('pending','approved','retired')`,
    ),
    check(
      "prepkit_companies_policy_check",
      sql`length(trim(${t.aiPolicyNotes})) > 0 and ${t.policySourceUrl} ~ '^https?://' and ${t.policyStaleDays} between 1 and 365 and not (${t.verificationStatus} = 'unverified' and ${t.allowsAI} = 'yes')`,
    ),
  ],
);

export const questions = pgTable(
  "prepkit_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    body: text("body"),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    patternId: text("pattern_id")
      .notNull()
      .references(() => questionPatterns.id),
    difficulty: text("difficulty")
      .notNull()
      .references(() => difficultyLevels.id),
    externalUrl: text("external_url").notNull(),
    source: text("source").notNull(),
    license: text("license")
      .notNull()
      .references(() => licenses.id),
    sourceRepo: text("source_repo")
      .notNull()
      .references(() => sourceRepositories.id),
    sourceCommit: text("source_commit"),
    lastSynced: timestamp("last_synced", { withTimezone: true }),
    attribution: jsonb("attribution")
      .$type<import("@/lib/prepkit/companies").QuestionData["attribution"]>()
      .notNull(),
    listMemberships: jsonb("list_memberships")
      .$type<
        import("@/lib/prepkit/companies").QuestionData["listMemberships"]
      >()
      .notNull()
      .default(sql`'[]'::jsonb`),
    status: text("status").notNull().default("pending"),
    searchText: text("search_text").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`setweight(to_tsvector('simple'::regconfig, title), 'A') || setweight(to_tsvector('simple'::regconfig, search_text), 'B') || setweight(to_tsvector('simple'::regconfig, coalesce(body, '')), 'C')`,
    ),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_questions_topic_pattern_idx").on(
      t.topicId,
      t.patternId,
      t.status,
    ),
    index("prepkit_questions_search_idx").using("gin", t.searchVector),
    index("prepkit_questions_title_trgm_idx").using(
      "gin",
      sql`lower(${t.title}) public.gin_trgm_ops`,
    ),
    check(
      "prepkit_questions_status_check",
      sql`${t.status} in ('pending','approved','retired')`,
    ),
    check(
      "prepkit_questions_source_check",
      sql`${t.externalUrl} ~ '^https?://' and (${t.sourceCommit} is null or ${t.sourceCommit} ~ '^[a-f0-9]{40}$')`,
    ),
    check(
      "prepkit_questions_memberships_check",
      sql`jsonb_typeof(${t.listMemberships}) = 'array' and ${t.listMemberships} <@ '["blind_75","grind_75","neetcode_150"]'::jsonb`,
    ),
  ],
);

export const companyQuestions = pgTable(
  "prepkit_company_questions",
  {
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "cascade" }),
    directAnswer: text("direct_answer").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.questionId] }),
    index("prepkit_company_questions_question_idx").on(
      t.questionId,
      t.companyId,
    ),
    check(
      "prepkit_company_questions_answer_check",
      sql`length(trim(${t.directAnswer})) between 1 and 500`,
    ),
  ],
);

// Content-depth program (2026-12-09): PrepKit-written practice questions.
// Global editorial records with no source repository, commit or company link;
// every public surface labels them as PrepKit-written practice material.
// Published only through `scripts/prepkit-seed/original-questions.ts`, which
// appends a `prepkit_editorial_audit_events` row (aggregate
// `original_question`) per insert or revision. Rows are retired, never deleted.
export const originalQuestions = pgTable(
  "prepkit_original_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    kind: text("kind")
      .$type<import("@/lib/prepkit/original-questions").OriginalQuestionKind>()
      .notNull(),
    topicId: text("topic_id")
      .notNull()
      .references(() => topics.id),
    patternId: text("pattern_id").references(() => questionPatterns.id),
    languageId: text("language_id").references(() => languages.id),
    roleIds: jsonb("role_ids")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    difficulty: text("difficulty")
      .notNull()
      .references(() => difficultyLevels.id),
    snippet:
      jsonb("snippet").$type<
        import("@/lib/prepkit/original-questions").OriginalQuestion["snippet"]
      >(),
    /** Prompt 67 A.3: optional level, `junior`, `mid` or `senior`. */
    seniority:
      text("seniority").$type<
        import("@/lib/prepkit/original-questions").OriginalQuestionSeniority
      >(),
    /** Prompt 67 A.3: optional rubric dimensions, the main one first. */
    rubricDimensions: jsonb("rubric_dimensions").$type<string[]>(),
    copies: jsonb("copies")
      .$type<
        Record<
          string,
          import("@/lib/prepkit/original-questions").OriginalQuestionCopy
        >
      >()
      .notNull(),
    license: text("license").notNull().default("prepkit-original"),
    contentHash: text("content_hash").notNull(),
    status: text("status").notNull().default("pending"),
    reviewedAt: timestamp("reviewed_at", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    version: integer("version").notNull().default(1),
    searchText: text("search_text").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`to_tsvector('simple'::regconfig, search_text)`,
    ),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "prepkit_original_questions_level_check",
      sql`(${t.seniority} is null or ${t.seniority} in ('junior','mid','senior')) and (${t.rubricDimensions} is null or (jsonb_typeof(${t.rubricDimensions}) = 'array' and jsonb_array_length(${t.rubricDimensions}) between 1 and 3))`,
    ),
    index("prepkit_original_questions_topic_idx").on(t.topicId, t.status),
    index("prepkit_original_questions_language_idx").on(t.languageId, t.status),
    index("prepkit_original_questions_search_idx").using("gin", t.searchVector),
    check(
      "prepkit_original_questions_kind_check",
      sql`${t.kind} in ('concept','coding','system_design','behavioral','language')`,
    ),
    check(
      "prepkit_original_questions_status_check",
      sql`${t.status} in ('pending','approved','retired')`,
    ),
    check(
      "prepkit_original_questions_difficulty_check",
      sql`${t.difficulty} in ('easy','medium','hard')`,
    ),
    check(
      "prepkit_original_questions_slug_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.slug}) <= 120`,
    ),
    check(
      "prepkit_original_questions_language_kind_check",
      sql`${t.kind} <> 'language' or ${t.languageId} is not null`,
    ),
    check(
      "prepkit_original_questions_shape_check",
      sql`jsonb_typeof(${t.roleIds}) = 'array' and jsonb_typeof(${t.copies}) = 'object' and (${t.snippet} is null or jsonb_typeof(${t.snippet}) = 'object') and ${t.contentHash} ~ '^[a-f0-9]{64}$' and ${t.version} >= 1`,
    ),
  ],
);
export type OriginalQuestionRow = typeof originalQuestions.$inferSelect;

export const editorialAuditEvents = pgTable(
  "prepkit_editorial_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").notNull(),
    aggregate: text("aggregate").notNull(),
    entityId: uuid("entity_id").notNull(),
    action: text("action").notNull(),
    reason: text("reason").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_editorial_audit_idempotency_idx").on(
      t.actorUserId,
      t.idempotencyKey,
    ),
    index("prepkit_editorial_audit_entity_idx").on(t.aggregate, t.entityId),
  ],
);

export type Company = typeof companies.$inferSelect;
export type Question = typeof questions.$inferSelect;

// PrepKit roadmap, member progress, and favorites aggregate. Roadmap content
// is globally curated; progress and favorites are always scoped by user_id.
export const roadmaps = pgTable(
  "prepkit_roadmaps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    topicId: text("topic_id").references(() => topics.id, {
      onDelete: "restrict",
    }),
    origin: text("origin").notNull(),
    sourceRepo: text("source_repo").references(() => sourceRepositories.id, {
      onDelete: "restrict",
    }),
    sourceCommit: text("source_commit"),
    license: text("license").references(() => licenses.id, {
      onDelete: "restrict",
    }),
    lastSynced: timestamp("last_synced", { withTimezone: true }),
    attribution: jsonb("attribution")
      .$type<import("@/lib/prepkit/roadmaps").RoadmapAttribution>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("pending"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_roadmaps_role_status_idx").on(t.roleId, t.status, t.slug),
    index("prepkit_roadmaps_topic_status_idx").on(t.topicId, t.status, t.slug),
    index("prepkit_roadmaps_source_idx").on(t.sourceRepo, t.sourceCommit),
    check(
      "prepkit_roadmaps_slug_check",
      sql`${t.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(${t.slug}) <= 80 and ${t.slug} not in ('admin','api','best','interview','roadmap')`,
    ),
    check(
      "prepkit_roadmaps_text_check",
      sql`length(trim(${t.title})) between 1 and 200 and length(trim(${t.description})) between 1 and 4000`,
    ),
    check(
      "prepkit_roadmaps_origin_check",
      sql`${t.origin} in ('original','derived') and ((${t.origin} = 'original' and ${t.sourceRepo} is null and ${t.sourceCommit} is null and ${t.license} is null and ${t.lastSynced} is null) or (${t.origin} = 'derived' and ${t.sourceRepo} is not null and ${t.sourceCommit} ~ '^[a-f0-9]{40}$' and ${t.license} is not null and ${t.lastSynced} is not null))`,
    ),
    check(
      "prepkit_roadmaps_status_check",
      sql`${t.status} in ('pending','approved','retired')`,
    ),
    check("prepkit_roadmaps_version_check", sql`${t.version} > 0`),
  ],
);

export const roadmapNodes = pgTable(
  "prepkit_roadmap_nodes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    roadmapId: uuid("roadmap_id")
      .notNull()
      .references(() => roadmaps.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    parentId: uuid("parent_id").references((): AnyPgColumn => roadmapNodes.id, {
      onDelete: "cascade",
    }),
    position: integer("position").notNull(),
    directAnswer: text("direct_answer").notNull(),
    // 3x prompt 02: PrepKit-authored learning outcome and estimated study
    // effort (labelled as advice). Null means not yet reviewed; derived
    // roadmaps keep both null rather than inventing values.
    learningOutcome: text("learning_outcome"),
    effortHours: integer("effort_hours"),
    // 3x prompt 10: reviewed translations of `learning_outcome` for the
    // seven non-English locales. Null until reviewed; English stays in
    // `learning_outcome`.
    learningOutcomeLocales: jsonb("learning_outcome_locales").$type<
      import("@/lib/prepkit/roadmap-editor").RoadmapOutcomeLocales
    >(),
    // Prompt 68: part of the roadmap's editorial starter track. Written only
    // by `seed:prepkit roadmap-starter`, on steps of PrepKit-written
    // roadmaps; a view of the same steps, so progress is shared.
    starter: boolean("starter").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_roadmap_nodes_roadmap_idx").on(t.roadmapId, t.parentId),
    check(
      "prepkit_roadmap_nodes_value_check",
      sql`(${t.learningOutcome} is null or length(trim(${t.learningOutcome})) between 10 and 500) and (${t.effortHours} is null or ${t.effortHours} between 1 and 400)`,
    ),
    check(
      "prepkit_roadmap_nodes_outcome_locales_check",
      sql`${t.learningOutcomeLocales} is null or (${t.learningOutcome} is not null and jsonb_typeof(${t.learningOutcomeLocales}) = 'object' and ${t.learningOutcomeLocales} - array['es','fr','de','ar','ru','zh','ja'] = '{}'::jsonb and length(trim(coalesce(${t.learningOutcomeLocales}->>'es', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'fr', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'de', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'ar', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'ru', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'zh', ''))) between 10 and 500 and length(trim(coalesce(${t.learningOutcomeLocales}->>'ja', ''))) between 10 and 500)`,
    ),
    check(
      "prepkit_roadmap_nodes_text_check",
      sql`length(trim(${t.title})) between 1 and 200 and length(trim(${t.directAnswer})) between 1 and 1000 and ${t.position} >= 0`,
    ),
    check(
      "prepkit_roadmap_nodes_not_self_check",
      sql`${t.parentId} is null or ${t.parentId} <> ${t.id}`,
    ),
  ],
);

export const roadmapNodeResources = pgTable(
  "prepkit_roadmap_node_resources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => roadmapNodes.id, { onDelete: "cascade" }),
    resourceType: text("resource_type").notNull(),
    listingId: uuid("listing_id").references(() => listings.id, {
      onDelete: "restrict",
    }),
    questionId: uuid("question_id").references(() => questions.id, {
      onDelete: "restrict",
    }),
    externalUrl: text("external_url"),
    externalTitle: text("external_title"),
    position: integer("position").notNull(),
    attribution: jsonb("attribution")
      .$type<import("@/lib/prepkit/roadmaps").RoadmapAttribution>()
      .notNull()
      .default(sql`'{}'::jsonb`),
  },
  (t) => [
    uniqueIndex("prepkit_roadmap_node_resources_position_uniq").on(
      t.nodeId,
      t.position,
    ),
    index("prepkit_roadmap_node_resources_listing_idx").on(t.listingId),
    index("prepkit_roadmap_node_resources_question_idx").on(t.questionId),
    check(
      "prepkit_roadmap_node_resources_shape_check",
      sql`${t.position} >= 0 and ((${t.resourceType} = 'listing' and ${t.listingId} is not null and ${t.questionId} is null and ${t.externalUrl} is null and ${t.externalTitle} is null) or (${t.resourceType} = 'question' and ${t.listingId} is null and ${t.questionId} is not null and ${t.externalUrl} is null and ${t.externalTitle} is null) or (${t.resourceType} = 'external_link' and ${t.listingId} is null and ${t.questionId} is null and ${t.externalUrl} ~ '^https?://' and length(trim(${t.externalTitle})) between 1 and 200 and jsonb_typeof(${t.attribution}) = 'object' and ${t.attribution} ?& array['sourceUrl','party','notice'] and ${t.attribution}->>'sourceUrl' = ${t.externalUrl} and length(trim(${t.attribution}->>'party')) > 0 and length(trim(${t.attribution}->>'notice')) > 0))`,
    ),
  ],
);

/**
 * Prompt 64 P1-2: up to three PrepKit original practice questions under a
 * roadmap step ("Check yourself"). Written only by the reviewed seed in
 * `data/prepkit-seed/roadmap-practice.json`, which resolves slugs against
 * approved questions; reads show approved questions only.
 */
export const roadmapNodePractice = pgTable(
  "prepkit_roadmap_node_practice",
  {
    nodeId: uuid("node_id")
      .notNull()
      .references(() => roadmapNodes.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => originalQuestions.id, { onDelete: "restrict" }),
    position: smallint("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.nodeId, t.questionId] }),
    uniqueIndex("prepkit_roadmap_node_practice_position_uniq").on(
      t.nodeId,
      t.position,
    ),
    index("prepkit_roadmap_node_practice_question_idx").on(t.questionId),
    check(
      "prepkit_roadmap_node_practice_position_check",
      sql`${t.position} between 0 and 2`,
    ),
  ],
);

export const roadmapProgress = pgTable(
  "prepkit_roadmap_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roadmapId: uuid("roadmap_id")
      .notNull()
      .references(() => roadmaps.id, { onDelete: "cascade" }),
    completedNodeIds: uuid("completed_node_ids")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roadmapId] }),
    index("prepkit_roadmap_progress_dashboard_idx").on(t.userId, t.updatedAt),
    check("prepkit_roadmap_progress_version_check", sql`${t.version} > 0`),
  ],
);

/**
 * Prompt 61 P3.12: a member's own supplemental resources on a roadmap. They
 * sit beside the curated ordered nodes and never change the editorial tree
 * or count toward the free tracked-step limit. Deleted with the account.
 */
export const memberRoadmapListings = pgTable(
  "prepkit_member_roadmap_listings",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roadmapId: uuid("roadmap_id")
      .notNull()
      .references(() => roadmaps.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.roadmapId, t.listingId] }),
    index("prepkit_member_roadmap_listings_listing_idx").on(
      t.userId,
      t.listingId,
    ),
  ],
);

export const favorites = pgTable(
  "prepkit_favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.targetType, t.targetId] }),
    index("prepkit_favorites_dashboard_idx").on(
      t.userId,
      t.targetType,
      t.createdAt,
      t.targetId,
    ),
    check(
      "prepkit_favorites_target_type_check",
      sql`${t.targetType} in ('listing','company','question','roadmap')`,
    ),
  ],
);

export const memberRetentionAuditEvents = pgTable(
  "prepkit_member_retention_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    eventType: text("event_type").notNull(),
    requestId: text("request_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_member_retention_audit_request_uniq").on(
      t.userId,
      t.eventType,
      t.requestId,
    ),
    index("prepkit_member_retention_audit_user_idx").on(t.userId, t.createdAt),
    check(
      "prepkit_member_retention_audit_type_check",
      sql`${t.eventType} in ('guest_merge','limit_hit','flashcard_merge')`,
    ),
  ],
);

/**
 * Prompt 68: a member's own flashcard marks on PrepKit-written practice
 * questions. Self-assessment only ("Got it" or "Review again"), never a
 * measurement: the question, the mark, how many times it was marked and
 * when. `last_request_id` is the random id of the last accepted mark, so a
 * retried request is a no-op. Deleted with the account or the question.
 */
export const flashcardProgress = pgTable(
  "prepkit_flashcard_progress",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    questionId: uuid("question_id")
      .notNull()
      .references(() => originalQuestions.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    reviewCount: integer("review_count").notNull().default(1),
    lastRequestId: text("last_request_id"),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.questionId] }),
    index("prepkit_flashcard_progress_user_idx").on(t.userId, t.updatedAt),
    check(
      "prepkit_flashcard_progress_status_check",
      sql`${t.status} in ('known','review')`,
    ),
    check(
      "prepkit_flashcard_progress_counts_check",
      sql`${t.reviewCount} >= 0 and ${t.version} > 0 and (${t.lastRequestId} is null or length(${t.lastRequestId}) between 8 and 120)`,
    ),
  ],
);
export type FlashcardProgress = typeof flashcardProgress.$inferSelect;

export type Roadmap = typeof roadmaps.$inferSelect;
export type RoadmapNode = typeof roadmapNodes.$inferSelect;
export type RoadmapProgress = typeof roadmapProgress.$inferSelect;
export type Favorite = typeof favorites.$inferSelect;

// PrepKit ingestion and attribution aggregate (prompt 19). Runs, snapshots,
// license snapshots, and derived-record provenance are written only by the
// ingestion service in `src/server/prepkit/ingestion.ts`.
export const ingestionRuns = pgTable(
  "prepkit_ingestion_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    source: text("source").notNull().default("repository"),
    manifestHash: text("manifest_hash"),
    sourceRepo: text("source_repo").references(() => sourceRepositories.id, {
      onDelete: "restrict",
    }),
    trigger: text("trigger").notNull(),
    status: text("status").notNull().default("queued"),
    attempt: integer("attempt").notNull().default(1),
    pinnedCommit: text("pinned_commit"),
    upstreamHeadCommit: text("upstream_head_commit"),
    licenseSha256: text("license_sha256"),
    requestedBy: uuid("requested_by"),
    idempotencyKey: text("idempotency_key"),
    requestReason: text("request_reason"),
    insertedCount: integer("inserted_count").notNull().default(0),
    updatedCount: integer("updated_count").notNull().default(0),
    unchangedCount: integer("unchanged_count").notNull().default(0),
    rejectedCount: integer("rejected_count").notNull().default(0),
    retiredCount: integer("retired_count").notNull().default(0),
    rejectionSummary: jsonb("rejection_summary")
      .$type<Record<string, number>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    errorCode: text("error_code"),
    errorSummary: text("error_summary"),
    startedAt: timestamp("started_at", { withTimezone: true, precision: 3 }),
    finishedAt: timestamp("finished_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_ingestion_runs_source_idx").on(t.sourceRepo, t.createdAt),
    index("prepkit_ingestion_runs_status_idx").on(t.status, t.createdAt),
    uniqueIndex("prepkit_ingestion_runs_active_uniq")
      .on(t.sourceRepo)
      .where(sql`${t.status} in ('queued','running')`),
    uniqueIndex("prepkit_ingestion_runs_request_uniq").on(
      t.requestedBy,
      t.idempotencyKey,
    ),
    check(
      "prepkit_ingestion_runs_origin_check",
      sql`(${t.source} = 'repository' and ${t.sourceRepo} is not null and ${t.pinnedCommit} is not null and ${t.manifestHash} is null) or (${t.source} = 'firecrawl' and ${t.sourceRepo} is null and ${t.pinnedCommit} is null and ${t.manifestHash} is not null and ${t.manifestHash} ~ '^[a-f0-9]{64}$')`,
    ),
    check(
      "prepkit_ingestion_runs_status_check",
      sql`${t.status} in ('queued','running','succeeded','failed','quarantined')`,
    ),
    check(
      "prepkit_ingestion_runs_trigger_check",
      sql`${t.trigger} in ('schedule','manual','cli','retry')`,
    ),
    check(
      "prepkit_ingestion_runs_values_check",
      sql`${t.pinnedCommit} ~ '^[a-f0-9]{40}$' and (${t.upstreamHeadCommit} is null or ${t.upstreamHeadCommit} ~ '^[a-f0-9]{40}$') and (${t.licenseSha256} is null or ${t.licenseSha256} ~ '^[a-f0-9]{64}$') and ${t.attempt} between 1 and 10 and ${t.insertedCount} >= 0 and ${t.updatedCount} >= 0 and ${t.unchangedCount} >= 0 and ${t.rejectedCount} >= 0 and ${t.retiredCount} >= 0 and (${t.errorSummary} is null or length(${t.errorSummary}) <= 500) and (${t.requestReason} is null or length(${t.requestReason}) <= 500) and (${t.finishedAt} is null or ${t.startedAt} is not null)`,
    ),
    check(
      "prepkit_ingestion_runs_manual_check",
      sql`(${t.trigger} <> 'manual') or (${t.requestedBy} is not null and ${t.idempotencyKey} is not null and ${t.requestReason} is not null)`,
    ),
  ],
);

export const sourceSnapshots = pgTable(
  "prepkit_source_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceRepo: text("source_repo")
      .notNull()
      .references(() => sourceRepositories.id, { onDelete: "restrict" }),
    commit: text("commit").notNull(),
    filePath: text("file_path").notNull(),
    contentHash: text("content_hash").notNull(),
    gitBlobSha: text("git_blob_sha").notNull(),
    byteSize: integer("byte_size").notNull(),
    runId: uuid("run_id")
      .notNull()
      .references(() => ingestionRuns.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_source_snapshots_file_uniq").on(
      t.sourceRepo,
      t.commit,
      t.filePath,
    ),
    check(
      "prepkit_source_snapshots_values_check",
      sql`${t.commit} ~ '^[a-f0-9]{40}$' and ${t.contentHash} ~ '^[a-f0-9]{64}$' and ${t.gitBlobSha} ~ '^[a-f0-9]{40}$' and ${t.byteSize} >= 0 and length(${t.filePath}) between 1 and 512`,
    ),
  ],
);

export const sourceLicenseSnapshots = pgTable(
  "prepkit_source_license_snapshots",
  {
    sourceRepo: text("source_repo")
      .notNull()
      .references(() => sourceRepositories.id, { onDelete: "restrict" }),
    commit: text("commit").notNull(),
    licensePath: text("license_path").notNull(),
    sha256: text("sha256").notNull(),
    licenseText: text("license_text").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sourceRepo, t.commit] }),
    check(
      "prepkit_source_license_snapshots_values_check",
      sql`${t.commit} ~ '^[a-f0-9]{40}$' and ${t.sha256} ~ '^[a-f0-9]{64}$' and length(${t.licenseText}) between 1 and 65536`,
    ),
  ],
);

export const derivedRecords = pgTable(
  "prepkit_derived_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceRepo: text("source_repo")
      .notNull()
      .references(() => sourceRepositories.id, { onDelete: "restrict" }),
    sourceKey: text("source_key").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    sourceCommit: text("source_commit").notNull(),
    sourcePath: text("source_path").notNull(),
    license: text("license")
      .notNull()
      .references(() => licenses.id, { onDelete: "restrict" }),
    lastSynced: timestamp("last_synced", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    contentHash: text("content_hash").notNull(),
    section: text("section").notNull(),
    state: text("state").notNull().default("active"),
    attribution: jsonb("attribution")
      .$type<import("@/lib/prepkit/ingestion").AttributionPayload>()
      .notNull(),
    lastRunId: uuid("last_run_id")
      .notNull()
      .references(() => ingestionRuns.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_derived_records_key_uniq").on(
      t.sourceRepo,
      t.sourceKey,
    ),
    uniqueIndex("prepkit_derived_records_entity_uniq").on(
      t.entityType,
      t.entityId,
    ),
    index("prepkit_derived_records_commit_idx").on(
      t.sourceRepo,
      t.sourceCommit,
    ),
    check(
      "prepkit_derived_records_values_check",
      sql`${t.entityType} in ('listing','question','roadmap') and ${t.section} in ('directory','share-alike') and ${t.state} in ('active','removed','quarantined') and ${t.sourceCommit} ~ '^[a-f0-9]{40}$' and ${t.contentHash} ~ '^[a-f0-9]{64}$' and length(${t.sourceKey}) between 1 and 300 and jsonb_typeof(${t.attribution}) = 'object' and ${t.attribution} ?& array['author','repositoryUrl','licenseName','licenseUrl','licenseText','licenseSha256','sourceUrl','workTitle','modificationNote','section']`,
    ),
  ],
);

export const ingestionDeadLetters = pgTable(
  "prepkit_ingestion_dead_letters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceRepo: text("source_repo")
      .notNull()
      .references(() => sourceRepositories.id, { onDelete: "restrict" }),
    lastRunId: uuid("last_run_id")
      .notNull()
      .references(() => ingestionRuns.id, { onDelete: "restrict" }),
    failedAttempts: integer("failed_attempts").notNull(),
    errorCode: text("error_code").notNull(),
    errorSummary: text("error_summary").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true, precision: 3 }),
    resolvedBy: uuid("resolved_by"),
    resolutionNote: text("resolution_note"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_ingestion_dead_letters_open_uniq")
      .on(t.sourceRepo)
      .where(sql`${t.resolvedAt} is null`),
    check(
      "prepkit_ingestion_dead_letters_values_check",
      sql`${t.failedAttempts} >= 1 and length(${t.errorSummary}) <= 500 and ((${t.resolvedAt} is null and ${t.resolvedBy} is null and ${t.resolutionNote} is null) or (${t.resolvedAt} is not null and ${t.resolvedBy} is not null and length(trim(${t.resolutionNote})) between 3 and 500))`,
    ),
  ],
);

export const ingestionAuditEvents = pgTable(
  "prepkit_ingestion_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceRepo: text("source_repo").notNull(),
    runId: uuid("run_id"),
    actorUserId: uuid("actor_user_id"),
    actorKind: text("actor_kind").notNull(),
    action: text("action").notNull(),
    requestedCommit: text("requested_commit"),
    resolvedCommit: text("resolved_commit"),
    priorLicenseSha256: text("prior_license_sha256"),
    newLicenseSha256: text("new_license_sha256"),
    classification: text("classification"),
    counts: jsonb("counts")
      .$type<Record<string, number>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_ingestion_audit_source_idx").on(t.sourceRepo, t.createdAt),
    index("prepkit_ingestion_audit_run_idx").on(t.runId),
    check(
      "prepkit_ingestion_audit_values_check",
      sql`${t.actorKind} in ('system','admin') and ${t.action} in ('sync_requested','sync_started','sync_succeeded','sync_failed','sync_quarantined','dead_lettered','dead_letter_resolved') and (${t.actorKind} <> 'admin' or ${t.actorUserId} is not null) and (${t.reason} is null or length(${t.reason}) <= 500)`,
    ),
  ],
);

/**
 * Prompt 39 contract: license/attribution exceptions detected across listings,
 * questions and roadmaps. A row stays `open` until an admin resolves it after
 * the condition clears, or retires the affected record. Closure evidence is
 * also written to `prepkit_editorial_audit_events`.
 */
export const licenseExceptions = pgTable(
  "prepkit_license_exceptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kind: text("kind").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    sourceRepo: text("source_repo"),
    evidence: jsonb("evidence")
      .$type<Record<string, string | null>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text("status").notNull().default("open"),
    closedAt: timestamp("closed_at", { withTimezone: true, precision: 3 }),
    closedBy: uuid("closed_by"),
    closureNote: text("closure_note"),
    version: integer("version").notNull().default(1),
    detectedAt: timestamp("detected_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_license_exceptions_open_uniq")
      .on(t.kind, t.entityType, t.entityId)
      .where(sql`${t.status} = 'open'`),
    index("prepkit_license_exceptions_status_idx").on(t.status, t.detectedAt),
    check(
      "prepkit_license_exceptions_values_check",
      sql`${t.kind} in ('missing_license','unverified_repository','link_only_violation','share_alike_outside_section') and ${t.entityType} in ('listing','question','roadmap') and ${t.status} in ('open','resolved','retired') and ${t.version} > 0 and ((${t.status} = 'open' and ${t.closedAt} is null and ${t.closedBy} is null and ${t.closureNote} is null) or (${t.status} <> 'open' and ${t.closedAt} is not null and ${t.closedBy} is not null and length(trim(${t.closureNote})) between 3 and 500))`,
    ),
  ],
);

export type LicenseException = typeof licenseExceptions.$inferSelect;
export type IngestionRun = typeof ingestionRuns.$inferSelect;
export type SourceSnapshot = typeof sourceSnapshots.$inferSelect;
export type DerivedRecord = typeof derivedRecords.$inferSelect;
export type IngestionDeadLetter = typeof ingestionDeadLetters.$inferSelect;

// Prompt 21: append-only evidence for factual web acquisition and link review.
export const seedEvidence = pgTable(
  "prepkit_seed_evidence",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    runId: uuid("run_id")
      .notNull()
      .references(() => ingestionRuns.id, { onDelete: "restrict" }),
    sourceUrl: text("source_url").notNull(),
    entityKind: text("entity_kind").notNull(),
    entityId: uuid("entity_id").notNull(),
    contentHash: text("content_hash").notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_seed_evidence_run_url_uniq").on(t.runId, t.sourceUrl),
    index("prepkit_seed_evidence_url_idx").on(t.sourceUrl, t.createdAt),
    // Latest evidence per entity: the company facet reads it per listing.
    // Ascending: a backward scan serves `created_at desc, id desc`.
    index("prepkit_seed_evidence_entity_idx").on(
      t.entityKind,
      t.entityId,
      t.createdAt,
      t.id,
    ),
    check(
      "prepkit_seed_evidence_values_check",
      sql`${t.entityKind} in ('listing','company','question') and ${t.sourceUrl} ~ '^https://' and ${t.contentHash} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);
export const seedLinkChecks = pgTable(
  "prepkit_seed_link_checks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    url: text("url").notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
    status: text("status").notNull(),
    httpStatus: integer("http_status"),
    reviewRequired: boolean("review_required").notNull(),
  },
  (t) => [
    uniqueIndex("prepkit_seed_link_checks_retry_uniq").on(t.url, t.checkedAt),
    check(
      "prepkit_seed_link_checks_status_check",
      sql`${t.status} in ('healthy','moved','broken','unverified') and ${t.url} ~ '^https://' and (${t.status} = 'healthy' or ${t.reviewRequired})`,
    ),
  ],
);

// Prompt 23: community submissions and their immutable moderation evidence.
// This aggregate is intentionally separate from listing editorial audit and
// every unused legacy billing table.
export const submissions = pgTable(
  "prepkit_submissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    submitterUserId: uuid("submitter_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    submitterEmail: text("submitter_email"),
    emailVerifiedAt: timestamp("email_verified_at", {
      withTimezone: true,
      precision: 3,
    }),
    emailVerificationTokenHash: text("email_verification_token_hash").unique(),
    emailVerificationExpiresAt: timestamp("email_verification_expires_at", {
      withTimezone: true,
      precision: 3,
    }),
    statusTokenHash: text("status_token_hash").notNull().unique(),
    proposal: jsonb("proposal")
      .$type<import("@/lib/prepkit/submissions").SubmissionProposal>()
      .notNull(),
    normalizedUrl: text("normalized_url").notNull(),
    status: text("status")
      .$type<import("@/lib/prepkit/submissions").SubmissionStatus>()
      .notNull()
      .default("draft"),
    listingKind: text("listing_kind")
      .$type<import("@/lib/prepkit/submissions").SubmissionKind>()
      .notNull(),
    badgeStatus: text("badge_status")
      .$type<import("@/lib/prepkit/submissions").BadgeStatus>()
      .notNull()
      .default("not_required"),
    badgeLastCheckedAt: timestamp("badge_last_checked_at", {
      withTimezone: true,
      precision: 3,
    }),
    badgeNextCheckAt: timestamp("badge_next_check_at", {
      withTimezone: true,
      precision: 3,
    }),
    badgeFailureReason: text("badge_failure_reason"),
    badgeReviewRequired: boolean("badge_review_required")
      .notNull()
      .default(false),
    /**
     * Prompt 41: the most recent successful badge check. The badge is
     * optional and never gates approval; this only records a verified link.
     */
    badgeVerifiedAt: timestamp("badge_verified_at", {
      withTimezone: true,
      precision: 3,
    }),
    moderatorNotes: text("moderator_notes"),
    decision: text("decision"),
    decidedBy: uuid("decided_by"),
    decidedAt: timestamp("decided_at", {
      withTimezone: true,
      precision: 3,
    }),
    listingId: uuid("listing_id")
      .unique()
      .references(() => listings.id, { onDelete: "restrict" }),
    commercialReference: uuid("commercial_reference").unique(),
    locale: text("locale").notNull().default("en"),
    /**
     * Prompt 37: set when the submitting member deleted their account. The
     * row stays as moderation evidence with no submitter identity.
     */
    submitterDeletedAt: timestamp("submitter_deleted_at", {
      withTimezone: true,
      precision: 3,
    }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_submissions_queue_idx").on(
      t.status,
      t.listingKind,
      t.createdAt,
      t.id,
    ),
    index("prepkit_submissions_normalized_url_idx").on(t.normalizedUrl),
    index("prepkit_submissions_badge_due_idx").on(
      t.badgeNextCheckAt,
      t.badgeStatus,
    ),
    check(
      "prepkit_submissions_status_check",
      sql`${t.status} in ('draft','pending','approved','rejected','needs_changes')`,
    ),
    check(
      "prepkit_submissions_kind_check",
      sql`${t.listingKind} in ('free_with_badge','paid','sponsored')`,
    ),
    check(
      "prepkit_submissions_badge_status_check",
      sql`${t.badgeStatus} in ('not_required','pending','passed','missing','error')`,
    ),
    check(
      "prepkit_submissions_identity_check",
      sql`(${t.submitterUserId} is not null or ${t.submitterEmail} is not null or ${t.submitterDeletedAt} is not null) and (${t.submitterEmail} is null or ${t.submitterEmail} = lower(trim(${t.submitterEmail})))`,
    ),
    check(
      "prepkit_submissions_guest_pending_check",
      sql`${t.status} = 'draft' or ${t.submitterUserId} is not null or ${t.emailVerifiedAt} is not null or ${t.submitterDeletedAt} is not null`,
    ),
    check(
      "prepkit_submissions_commercial_check",
      sql`(${t.listingKind} = 'free_with_badge' and ${t.commercialReference} is null) or (${t.listingKind} in ('paid','sponsored') and ${t.commercialReference} is not null)`,
    ),
    check(
      "prepkit_submissions_decision_check",
      sql`(${t.status} in ('draft','pending') and ${t.decision} is null and ${t.decidedBy} is null and ${t.decidedAt} is null) or (${t.status} in ('approved','rejected','needs_changes') and ${t.decision} = ${t.status} and ${t.decidedBy} is not null and ${t.decidedAt} is not null)`,
    ),
    check(
      "prepkit_submissions_listing_check",
      sql`(${t.status} = 'approved' and ${t.listingId} is not null) or (${t.status} <> 'approved' and ${t.listingId} is null)`,
    ),
    check(
      "prepkit_submissions_locale_check",
      sql`${t.locale} in ('en','es','fr','de','ar','ru','zh','ja')`,
    ),
  ],
);

export const moderationEvents = pgTable(
  "prepkit_moderation_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // Deliberately no FK: immutable evidence must survive submission/account
    // deletion and must not join a cascading TRUNCATE in legacy suites.
    submissionId: uuid("submission_id").notNull(),
    actorUserId: uuid("actor_user_id"),
    actorKind: text("actor_kind").notNull(),
    action: text("action").notNull(),
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    notes: text("notes"),
    requestKey: text("request_key"),
    requestHash: text("request_hash"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_moderation_events_submission_idx").on(
      t.submissionId,
      t.createdAt,
    ),
    uniqueIndex("prepkit_moderation_events_idempotency_idx")
      .on(t.actorUserId, t.requestKey)
      .where(sql`${t.actorUserId} is not null and ${t.requestKey} is not null`),
    check(
      "prepkit_moderation_events_actor_check",
      sql`${t.actorKind} in ('submitter','moderator','admin','system')`,
    ),
    check(
      "prepkit_moderation_events_status_check",
      sql`(${t.fromStatus} is null or ${t.fromStatus} in ('draft','pending','approved','rejected','needs_changes')) and (${t.toStatus} is null or ${t.toStatus} in ('draft','pending','approved','rejected','needs_changes'))`,
    ),
  ],
);

export type Submission = typeof submissions.$inferSelect;
export type ModerationEvent = typeof moderationEvents.$inferSelect;

/**
 * Prompt 67: one job a member prepares for. It holds personal data (the job
 * post and, when the member chose it, quoted resume lines inside the brief)
 * and is stored only after an explicit consent step. Deleting it keeps the
 * member's practice sessions and clears their job reference.
 */
export const jobs = pgTable(
  "prepkit_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    requestHash: text("request_hash").notNull(),
    language: text("language")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["language"]>()
      .notNull(),
    title: text("title").notNull(),
    companyId: uuid("company_id").references(() => companies.id, {
      onDelete: "set null",
    }),
    companyName: text("company_name"),
    interviewDate: date("interview_date", { mode: "string" }),
    roundType:
      text("round_type").$type<import("@/lib/prepkit/jobs").JobRoundType>(),
    jobPost: text("job_post").notNull(),
    jobPostHash: text("job_post_hash").notNull(),
    brief: jsonb("brief")
      .$type<import("@/lib/prepkit/jobs").RoleBrief>()
      .notNull(),
    includesResumeLines: boolean("includes_resume_lines").notNull(),
    /** A resume was added when the brief was made; its text never is stored. */
    resumeProvided: boolean("resume_provided").notNull().default(false),
    questionSet:
      jsonb("question_set").$type<
        import("@/lib/prepkit/jobs").JobQuestionSet
      >(),
    gapPlan: jsonb("gap_plan").$type<import("@/lib/prepkit/jobs").GapPlan>(),
    /** True when the stored plan explains every gap (a paid plan). */
    gapPlanFull: boolean("gap_plan_full").notNull().default(false),
    promptVersions: jsonb("prompt_versions")
      .$type<Record<string, string>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** Rounds started; a deleted session does not give a Free round back. */
    roundsStarted: integer("rounds_started").notNull().default(0),
    consentVersion: text("consent_version").notNull(),
    consentAt: timestamp("consent_at", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_jobs_request_idx").on(t.userId, t.requestId),
    index("prepkit_jobs_owner_idx").on(t.userId, t.createdAt),
    check(
      "prepkit_jobs_shape_check",
      sql`${t.language} in ('en','es','fr','de','ar','ru','zh','ja') and length(trim(${t.title})) between 1 and 160 and (${t.companyName} is null or length(${t.companyName}) <= 160) and length(${t.jobPost}) between 1 and 20000 and ${t.jobPostHash} ~ '^[a-f0-9]{64}$' and jsonb_typeof(${t.brief}) = 'object' and (${t.questionSet} is null or jsonb_typeof(${t.questionSet}) = 'object') and (${t.gapPlan} is null or jsonb_typeof(${t.gapPlan}) = 'object') and ${t.roundsStarted} >= 0 and length(${t.consentVersion}) between 1 and 40 and (${t.roundType} is null or ${t.roundType} in ('recruiter_screen','coding','system_design','behavioral','ai_engineering','ai_allowed','take_home'))`,
    ),
  ],
);

// T1/T5: key-free, member-owned practice aggregate. No provider credentials.
export const interviewSessions = pgTable(
  "prepkit_interview_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    requestHash: text("request_hash").notNull(),
    mode: text("mode")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["mode"]>()
      .notNull(),
    persona: text("persona")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["persona"]>()
      .notNull(),
    language: text("language")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["language"]>()
      .notNull(),
    companyId: uuid("company_id").references(() => companies.id, {
      onDelete: "set null",
    }),
    // Prompt 61 P2.3: the approved catalog question chosen at creation, if
    // any. It feeds Random question's last-40 repeat avoidance; retiring or
    // deleting the question never removes the member's session.
    questionId: uuid("question_id").references(() => questions.id, {
      onDelete: "set null",
    }),
    /**
     * Prompt 67. `mock` is every session before it; `job` is one round of a
     * targeted job; `drill` holds one drill answer; `ai_round` is a scenario
     * attempt. Only `mock` and `job` have an interviewer that asks questions.
     */
    kind: text("kind")
      .$type<import("@/lib/prepkit/interview").InterviewSessionKind>()
      .notNull()
      .default("mock"),
    /** The session a drill came from; deleting it deletes the drill session. */
    parentSessionId: uuid("parent_session_id").references(
      (): AnyPgColumn => interviewSessions.id,
      { onDelete: "cascade" },
    ),
    originalQuestionId: uuid("original_question_id").references(
      () => originalQuestions.id,
      { onDelete: "set null" },
    ),
    /** Prompt 67: the targeted job of a `job` round; cleared with the job. */
    jobId: uuid("job_id").references((): AnyPgColumn => jobs.id, {
      onDelete: "set null",
    }),
    /** Ordered questions the interviewer asks; null for an open session. */
    questionPlan:
      jsonb("question_plan").$type<
        import("@/lib/prepkit/question-plan").QuestionPlan
      >(),
    /** Null means the core rubric (every session before prompt 67). */
    rubric: jsonb("rubric").$type<import("@/lib/prepkit/rubric").RubricRef>(),
    promptVersion: text("prompt_version"),
    provider: text("provider").$type<"openrouter">().notNull(),
    model: text("model").notNull(),
    status: text("status")
      .$type<"active" | "completed" | "abandoned">()
      .notNull()
      .default("active"),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("prepkit_interview_request_idx").on(t.userId, t.requestId),
    index("prepkit_interview_owner_idx").on(t.userId, t.startedAt),
    check(
      "prepkit_interview_settings_check",
      sql`${t.mode} in ('technical','behavioral','system_design','genai') and ${t.persona} in ('supportive','neutral','challenging') and ${t.language} in ('en','es','fr','de','ar','ru','zh','ja') and ${t.provider} = 'openrouter' and length(${t.model}) between 3 and 160`,
    ),
    index("prepkit_interview_parent_idx").on(t.parentSessionId),
    index("prepkit_interview_job_idx").on(t.jobId),
    check(
      "prepkit_interview_kind_check",
      sql`${t.kind} in ('mock','job','drill','ai_round') and (${t.parentSessionId} is null or ${t.kind} = 'drill')`,
    ),
    check(
      "prepkit_interview_plan_check",
      sql`(${t.questionPlan} is null or jsonb_typeof(${t.questionPlan}) = 'object') and (${t.rubric} is null or jsonb_typeof(${t.rubric}) = 'object')`,
    ),
    check(
      "prepkit_interview_status_check",
      sql`(${t.status} = 'active' and ${t.endedAt} is null) or (${t.status} in ('completed','abandoned') and ${t.endedAt} is not null)`,
    ),
  ],
);

export const interviewAttempts = pgTable(
  "prepkit_interview_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    content: text("content").notNull(),
    status: text("status")
      .$type<"reserved" | "accepted" | "released" | "expired">()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("prepkit_interview_attempt_request_idx").on(
      t.sessionId,
      t.requestId,
    ),
    index("prepkit_interview_attempt_expiry_idx").on(t.expiresAt),
    check(
      "prepkit_interview_attempt_check",
      sql`${t.status} in ('reserved','accepted','released','expired') and length(trim(${t.content})) between 1 and 12000 and ${t.expiresAt} > ${t.createdAt} and ((${t.status} = 'accepted') = (${t.acceptedAt} is not null))`,
    ),
  ],
);

export const interviewTurns = pgTable(
  "prepkit_interview_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => interviewAttempts.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    role: text("role").$type<"user" | "assistant">().notNull(),
    content: text("content").notNull(),
    askedQuestionFingerprint: text("asked_question_fingerprint"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_interview_turn_sequence_idx").on(
      t.sessionId,
      t.sequence,
    ),
    uniqueIndex("prepkit_interview_turn_attempt_idx").on(t.attemptId, t.role),
    check(
      "prepkit_interview_turn_check",
      sql`${t.sequence} >= 0 and ${t.role} in ('user','assistant') and length(trim(${t.content})) between 1 and 12000 and ((${t.role} = 'assistant' and ${t.askedQuestionFingerprint} is not null and ${t.askedQuestionFingerprint} ~ '^[a-f0-9]{64}$') or (${t.role} = 'user' and ${t.askedQuestionFingerprint} is null))`,
    ),
  ],
);

export const interviewReports = pgTable(
  "prepkit_interview_reports",
  {
    sessionId: uuid("session_id")
      .primaryKey()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    report: jsonb("report")
      .$type<import("@/lib/prepkit/interview").InterviewReport>()
      .notNull(),
    provenance: text("provenance")
      .notNull()
      .default("untrusted_browser_feedback"),
    /** Prompt 67: rows written before the rubric registry are version 1. */
    rubricVersion: integer("rubric_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "prepkit_interview_report_version_check",
      sql`${t.rubricVersion} >= 1`,
    ),
    check(
      "prepkit_interview_report_check",
      sql`${t.provenance} = 'untrusted_browser_feedback' and jsonb_typeof(${t.report}) = 'object'`,
    ),
  ],
);

/**
 * Prompt 67: one row per graded dimension of an accepted report, drill grade
 * or round grade. Every graded piece of work owns a session row, so deleting
 * that session removes its scores. `evidence` quotes the member's own text
 * and is never logged or sent to analytics.
 */
export const rubricScores = pgTable(
  "prepkit_rubric_scores",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<import("@/lib/prepkit/interview").InterviewSessionKind>()
      .notNull(),
    mode: text("mode")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["mode"]>()
      .notNull(),
    rubricVersion: integer("rubric_version").notNull(),
    dimension: text("dimension").notNull(),
    scope: text("scope")
      .$type<import("@/lib/prepkit/rubric").RubricScope>()
      .notNull(),
    status: text("status").$type<"assessed" | "not_assessed">().notNull(),
    score: smallint("score"),
    evidence: jsonb("evidence")
      .$type<Array<{ turnId: string; excerpt: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** `catalog:<id>`, `original:<id>` or `generated`; null when unplanned. */
    questionRef: text("question_ref"),
    topicId: text("topic_id"),
    gradedAt: timestamp("graded_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_rubric_scores_session_dimension_uniq").on(
      t.sessionId,
      t.dimension,
    ),
    index("prepkit_rubric_scores_member_idx").on(
      t.userId,
      t.dimension,
      t.gradedAt,
    ),
    check(
      "prepkit_rubric_scores_shape_check",
      sql`${t.kind} in ('mock','job','drill','ai_round') and ${t.mode} in ('technical','behavioral','system_design','genai') and ${t.scope} in ('core','extension','round','job') and ${t.rubricVersion} >= 1 and ${t.dimension} ~ '^[a-z][a-z0-9_]{0,39}$' and jsonb_typeof(${t.evidence}) = 'array'`,
    ),
    check(
      "prepkit_rubric_scores_score_check",
      sql`(${t.status} = 'assessed' and ${t.score} between 1 and 4 and jsonb_array_length(${t.evidence}) >= 1) or (${t.status} = 'not_assessed' and ${t.score} is null and jsonb_array_length(${t.evidence}) = 0)`,
    ),
  ],
);

/**
 * Prompt 67 W.2: a weakness-loop drill. A report drill comes from one
 * dimension of an accepted report and goes when its source session is
 * deleted; a topic drill (Pro) comes from the AI-engineering bank. The drill
 * holds stored parts only (question snapshot, the member's quoted answer and
 * the report's tips); its text is a localized template.
 */
export const drills = pgTable(
  "prepkit_drills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    origin: text("origin")
      .$type<import("@/lib/prepkit/drills").DrillOrigin>()
      .notNull(),
    sourceSessionId: uuid("source_session_id").references(
      (): AnyPgColumn => interviewSessions.id,
      { onDelete: "cascade" },
    ),
    dimension: text("dimension").notNull(),
    mode: text("mode")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["mode"]>()
      .notNull(),
    language: text("language")
      .$type<import("@/lib/prepkit/interview").InterviewSettings["language"]>()
      .notNull(),
    /** `catalog:<id>`, `original:<id>`, `generated`, or null. */
    questionRef: text("question_ref"),
    topicId: text("topic_id"),
    questionText: text("question_text").notNull(),
    /** The member's quoted answer that scored low; null for a topic drill. */
    weakExcerpt: text("weak_excerpt"),
    sourceScore: smallint("source_score"),
    tips: jsonb("tips").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    step: smallint("step").notNull().default(0),
    dueDay: date("due_day", { mode: "string" }).notNull(),
    state: text("state")
      .$type<import("@/lib/prepkit/drills").DrillState>()
      .notNull()
      .default("open"),
    lastStatus: text("last_status").$type<"assessed" | "not_assessed">(),
    lastScore: smallint("last_score"),
    attempts: integer("attempts").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    uniqueIndex("prepkit_drills_source_dimension_uniq").on(
      t.sourceSessionId,
      t.dimension,
    ),
    uniqueIndex("prepkit_drills_topic_uniq")
      .on(t.userId, t.questionRef, t.dimension)
      .where(sql`${t.origin} = 'topic'`),
    index("prepkit_drills_member_due_idx").on(t.userId, t.state, t.dueDay),
    check(
      "prepkit_drills_shape_check",
      sql`${t.origin} in ('report','topic') and ((${t.origin} = 'report') = (${t.sourceSessionId} is not null)) and ${t.state} in ('open','retired') and ${t.dimension} ~ '^[a-z][a-z0-9_]{0,39}$' and ${t.mode} in ('technical','behavioral','system_design','genai') and ${t.language} in ('en','es','fr','de','ar','ru','zh','ja') and length(${t.questionText}) between 1 and 2000 and (${t.weakExcerpt} is null or length(${t.weakExcerpt}) between 1 and 2000) and (${t.sourceScore} is null or ${t.sourceScore} between 1 and 4) and jsonb_typeof(${t.tips}) = 'array' and ${t.step} between 0 and 5 and ${t.attempts} >= 0 and (${t.lastStatus} is null or ${t.lastStatus} in ('assessed','not_assessed')) and (${t.lastScore} is null or ${t.lastScore} between 1 and 4)`,
    ),
  ],
);

/**
 * One try at a drill. The row is made when the drill session starts
 * (`pending`) and filled when the server accepts the browser's grade. The
 * answer is the member's accepted message; the grade's quotes are checked
 * against it.
 */
export const drillAttempts = pgTable(
  "prepkit_drill_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    drillId: uuid("drill_id")
      .notNull()
      .references(() => drills.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    /** The start request id: a retried start finds the same attempt. */
    idempotencyKey: uuid("idempotency_key").notNull(),
    status: text("status")
      .$type<import("@/lib/prepkit/drills").DrillAttemptStatus>()
      .notNull()
      .default("pending"),
    answer: text("answer"),
    score: smallint("score"),
    evidence: jsonb("evidence")
      .$type<Array<{ turnId: string; excerpt: string }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    tips: jsonb("tips").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    feedback: text("feedback"),
    previousScore: smallint("previous_score"),
    promptVersion: text("prompt_version"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    gradedAt: timestamp("graded_at", { withTimezone: true, precision: 3 }),
  },
  (t) => [
    uniqueIndex("prepkit_drill_attempts_session_uniq").on(t.sessionId),
    uniqueIndex("prepkit_drill_attempts_request_uniq").on(
      t.userId,
      t.idempotencyKey,
    ),
    index("prepkit_drill_attempts_drill_idx").on(t.drillId, t.createdAt),
    check(
      "prepkit_drill_attempts_shape_check",
      sql`${t.status} in ('pending','assessed','not_assessed') and jsonb_typeof(${t.evidence}) = 'array' and jsonb_typeof(${t.tips}) = 'array' and (${t.answer} is null or length(${t.answer}) between 1 and 12000) and (${t.feedback} is null or length(${t.feedback}) <= 600) and (${t.previousScore} is null or ${t.previousScore} between 1 and 4) and ((${t.status} = 'pending' and ${t.answer} is null and ${t.score} is null and ${t.gradedAt} is null) or (${t.status} = 'assessed' and ${t.answer} is not null and ${t.score} between 1 and 4 and jsonb_array_length(${t.evidence}) >= 1 and ${t.gradedAt} is not null) or (${t.status} = 'not_assessed' and ${t.answer} is not null and ${t.score} is null and jsonb_array_length(${t.evidence}) = 0 and ${t.gradedAt} is not null))`,
    ),
  ],
);

// Counts survive transcript deletion; account erasure still cascades.
export const interviewDailyUsage = pgTable(
  "prepkit_interview_daily_usage",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    accepted: integer("accepted").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.day] }),
    check(
      "prepkit_interview_usage_check",
      sql`${t.accepted} >= 0 and ${t.day} ~ '^\\d{4}-\\d{2}-\\d{2}$'`,
    ),
  ],
);

/**
 * Prompt 33: one upvote per member and approved listing. The listing's
 * `upvotes` counter is maintained in the same transaction as this row.
 */
export const listingUpvotes = pgTable(
  "prepkit_listing_upvotes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.listingId] }),
    index("prepkit_listing_upvotes_listing_idx").on(t.listingId),
  ],
);

/**
 * Prompt 33: a member's report or suggested edit about a public item. It is
 * moderation input only; it never edits the item. The moderation console
 * (prompt 39) owns review. Rows keep the reporter for abuse handling and are
 * scoped to that member for idempotent retries.
 */
export const itemReports = pgTable(
  "prepkit_item_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type")
      .$type<import("@/lib/prepkit/item-reports").ItemReportTarget>()
      .notNull(),
    targetId: uuid("target_id").notNull(),
    reason: text("reason")
      .$type<import("@/lib/prepkit/item-reports").ItemReportReason>()
      .notNull(),
    details: text("details").notNull(),
    locale: text("locale").notNull(),
    status: text("status").notNull().default("open"),
    requestId: text("request_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_item_reports_request_idx").on(t.userId, t.requestId),
    index("prepkit_item_reports_queue_idx").on(t.status, t.createdAt),
    index("prepkit_item_reports_target_idx").on(t.targetType, t.targetId),
    check(
      "prepkit_item_reports_target_type_check",
      sql`${t.targetType} in ('listing','company','question','roadmap')`,
    ),
    check(
      "prepkit_item_reports_reason_check",
      sql`${t.reason} in ('broken_link','incorrect','attribution','outdated_policy','other')`,
    ),
    check(
      "prepkit_item_reports_status_check",
      sql`${t.status} in ('open','resolved','dismissed')`,
    ),
    check(
      "prepkit_item_reports_text_check",
      // Prompt 70 P2-8: details are optional for a broken link only.
      sql`(length(trim(${t.details})) between 1 and 1000 or (${t.reason} = 'broken_link' and length(${t.details}) = 0)) and length(${t.requestId}) between 8 and 120`,
    ),
  ],
);

/**
 * Prompt 37: a member's own account preferences. A missing row means the
 * defaults: no stored language, no newsletter consent, and submission emails
 * on. Newsletter consent is explicit opt-in and records when it was given.
 */
export const memberPreferences = pgTable(
  "prepkit_member_preferences",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    locale: text("locale"),
    newsletterOptIn: boolean("newsletter_opt_in").notNull().default(false),
    newsletterConsentAt: timestamp("newsletter_consent_at", {
      withTimezone: true,
      precision: 3,
    }),
    submissionEmails: boolean("submission_emails").notNull().default(true),
    /**
     * Prompt 67: every category is off until the member opts in, and each
     * opt-in records when it was given.
     */
    drillReminders: text("drill_reminders")
      .$type<import("@/lib/prepkit/notifications").DrillReminderSetting>()
      .notNull()
      .default("off"),
    drillRemindersConsentAt: timestamp("drill_reminders_consent_at", {
      withTimezone: true,
      precision: 3,
    }),
    policyAlerts: text("policy_alerts")
      .$type<import("@/lib/prepkit/notifications").PolicyAlertSetting>()
      .notNull()
      .default("off"),
    policyAlertsConsentAt: timestamp("policy_alerts_consent_at", {
      withTimezone: true,
      precision: 3,
    }),
    lifecycleEmails: boolean("lifecycle_emails").notNull().default(false),
    lifecycleConsentAt: timestamp("lifecycle_consent_at", {
      withTimezone: true,
      precision: 3,
    }),
    drillDailyCap: smallint("drill_daily_cap").notNull().default(5),
    /** Prompt 67 C.7: the last time the member saw the in-app change notice. */
    policyChangesSeenAt: timestamp("policy_changes_seen_at", {
      withTimezone: true,
      precision: 3,
    }),
    /** Prompt 71 P7.1: whether the "Guide me" launcher is shown (on by default). */
    guideLauncher: boolean("guide_launcher").notNull().default(true),
    /**
     * Prompt 71 P7.1: the live guides the member finished, append-only and
     * deduplicated (`guide.complete`). Only ids of `LIVE_GUIDE_IDS`.
     */
    guidesCompleted: text("guides_completed")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "prepkit_member_preferences_locale_check",
      sql`${t.locale} is null or ${t.locale} in ('en','es','fr','de','ar','ru','zh','ja')`,
    ),
    check(
      "prepkit_member_preferences_consent_check",
      sql`${t.newsletterOptIn} = (${t.newsletterConsentAt} is not null)`,
    ),
    check(
      "prepkit_member_preferences_notifications_check",
      sql`${t.drillReminders} in ('off','daily','three_weekly') and ${t.policyAlerts} in ('off','each','weekly') and (${t.drillReminders} <> 'off') = (${t.drillRemindersConsentAt} is not null) and (${t.policyAlerts} <> 'off') = (${t.policyAlertsConsentAt} is not null) and ${t.lifecycleEmails} = (${t.lifecycleConsentAt} is not null) and ${t.drillDailyCap} between 1 and 10`,
    ),
  ],
);

/**
 * Prompt 67: one row per member, item and channel, claimed before anything
 * is sent, so a retried or overlapping job can never send an item twice.
 * `item_key` names the item (a change id, a UTC day), never any content.
 */
/**
 * Prompt 67 C.1: one field-level change to a company's AI policy. Entries
 * start as drafts (from the admin path or the policy seed) and reach members
 * only when an admin publishes them with a short human-written note.
 * Backfilled history is published as found and never sends anything.
 */
export const companyChanges = pgTable(
  "prepkit_company_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    changeType: text("change_type").$type<"ai_policy">().notNull(),
    field: text("field")
      .$type<
        | "allowsAI"
        | "verificationStatus"
        | "policySourceUrl"
        | "sourcePublishedAt"
      >()
      .notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    sourceUrl: text("source_url"),
    sourceDate: date("source_date", { mode: "string" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    /** Short, human-written; stays in `noteLocale`, its source language. */
    note: text("note"),
    noteLocale: text("note_locale").notNull().default("en"),
    status: text("status")
      .$type<"draft" | "published">()
      .notNull()
      .default("draft"),
    minor: boolean("minor").notNull().default(false),
    /** `admin`, `seed` or `backfill`; backfilled entries never send. */
    origin: text("origin").$type<"admin" | "seed" | "backfill">().notNull(),
    publishedBy: uuid("published_by").references(() => users.id, {
      onDelete: "set null",
    }),
    publishedAt: timestamp("published_at", {
      withTimezone: true,
      precision: 3,
    }),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_company_changes_key_uniq").on(t.idempotencyKey),
    index("prepkit_company_changes_company_idx").on(t.companyId, t.publishedAt),
    index("prepkit_company_changes_status_idx").on(t.status, t.publishedAt),
    check(
      "prepkit_company_changes_shape_check",
      sql`${t.changeType} in ('ai_policy') and ${t.field} in ('allowsAI','verificationStatus','policySourceUrl','sourcePublishedAt') and ${t.status} in ('draft','published') and ${t.origin} in ('admin','seed','backfill') and ${t.idempotencyKey} ~ '^[a-f0-9]{64}$' and ${t.noteLocale} in ('en','es','fr','de','ar','ru','zh','ja') and (${t.note} is null or length(trim(${t.note})) between 1 and 600) and (${t.sourceUrl} is null or ${t.sourceUrl} ~ '^https?://') and ((${t.status} = 'draft' and ${t.publishedAt} is null) or (${t.status} = 'published' and ${t.publishedAt} is not null))`,
    ),
  ],
);

/**
 * Prompt 67 R.1: an AI-allowed round scenario. PrepKit-written; imported as
 * a draft and shown only once approved. The answer key is stored apart from
 * what the member sees and is released only after findings are stored.
 */
export const scenarios = pgTable(
  "prepkit_scenarios",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull().unique(),
    mode: text("mode").$type<Scenario["mode"]>().notNull(),
    language: text("language").notNull(),
    difficulty: text("difficulty").notNull(),
    starter: boolean("starter").notNull().default(false),
    copies: jsonb("copies").$type<Scenario["copies"]>().notNull(),
    code: text("code").notNull(),
    answerKey: jsonb("answer_key")
      .$type<{
        defects: Scenario["defects"];
        verificationPlan: Scenario["verificationPlan"];
      }>()
      .notNull(),
    script: jsonb("script").$type<Scenario["script"] | null>(),
    status: text("status").$type<"draft" | "approved" | "retired">().notNull(),
    verification: text("verification").notNull(),
    license: text("license").notNull(),
    contentHash: text("content_hash").notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_scenarios_status_idx").on(t.status, t.mode),
    check(
      "prepkit_scenarios_shape_check",
      sql`${t.mode} in ('review','direct_verify') and ${t.status} in ('draft','approved','retired') and ${t.difficulty} in ('easy','medium','hard') and ${t.verification} in ('machine-verified','not-machine-verified') and ${t.license} = 'prepkit-original' and ${t.contentHash} ~ '^[a-f0-9]{64}$' and length(${t.code}) between 1 and 6000 and ((${t.mode} = 'direct_verify') = (${t.script} is not null))`,
    ),
  ],
);

/**
 * One member's round on a scenario. Findings are written once and never
 * changed; the report follows. Owns a `ai_round` practice session, so
 * deleting the session deletes the attempt and its rubric history.
 */
export const scenarioAttempts = pgTable(
  "prepkit_scenario_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scenarioId: uuid("scenario_id")
      .notNull()
      .references(() => scenarios.id, { onDelete: "restrict" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => interviewSessions.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    findings: jsonb("findings").$type<ScenarioFindings | null>(),
    findingsAt: timestamp("findings_at", { withTimezone: true, precision: 3 }),
    report: jsonb("report").$type<Record<string, unknown> | null>(),
    gradedAt: timestamp("graded_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_scenario_attempts_session_uniq").on(t.sessionId),
    uniqueIndex("prepkit_scenario_attempts_request_uniq").on(
      t.userId,
      t.requestId,
    ),
    index("prepkit_scenario_attempts_member_idx").on(t.userId, t.createdAt),
    check(
      "prepkit_scenario_attempts_shape_check",
      sql`(${t.findings} is null) = (${t.findingsAt} is null) and (${t.report} is null) = (${t.gradedAt} is null)`,
    ),
  ],
);

export const notificationDeliveries = pgTable(
  "prepkit_notification_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: text("category")
      .$type<import("@/lib/prepkit/notifications").NotificationCategory>()
      .notNull(),
    itemKey: text("item_key").notNull(),
    channel: text("channel").$type<"email" | "in_app">().notNull(),
    status: text("status")
      .$type<"claimed" | "sent" | "failed" | "seen">()
      .notNull(),
    attempts: smallint("attempts").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_notification_item_uniq").on(
      t.userId,
      t.itemKey,
      t.channel,
    ),
    index("prepkit_notification_status_idx").on(t.status, t.updatedAt),
    check(
      "prepkit_notification_shape_check",
      sql`${t.category} in ('drill_reminder','policy_alert','policy_digest','lifecycle') and ${t.channel} in ('email','in_app') and ${t.status} in ('claimed','sent','failed','seen') and ${t.attempts} between 1 and 10 and ${t.itemKey} ~ '^[a-z0-9][a-z0-9:._-]{0,119}$'`,
    ),
  ],
);

/**
 * Prompt 37: append-only evidence for member account actions (profile and
 * preference changes, data export, account deletion). No foreign key, so the
 * deletion record outlives the account; a trigger rejects UPDATE and DELETE.
 * The payload holds field names and counts only, never values or content.
 */
export const accountAuditEvents = pgTable(
  "prepkit_account_audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    eventType: text("event_type").notNull(),
    requestId: text("request_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_account_audit_request_uniq").on(
      t.userId,
      t.eventType,
      t.requestId,
    ),
    index("prepkit_account_audit_user_idx").on(t.userId, t.createdAt),
    check(
      "prepkit_account_audit_type_check",
      sql`${t.eventType} in ('profile_updated','preferences_updated','data_exported','account_deleted','legacy_data_exported')`,
    ),
    check(
      "prepkit_account_audit_request_check",
      sql`length(${t.requestId}) between 8 and 120`,
    ),
  ],
);

export type MemberPreferences = typeof memberPreferences.$inferSelect;
export type AccountAuditEvent = typeof accountAuditEvents.$inferSelect;

/**
 * Prompt 41: newsletter subscribers with double opt-in. This is a PrepKit
 * aggregate, separate from member preferences and every legacy table. The
 * address is kept only while it is needed to send (pending or confirmed);
 * unsubscribing clears it and keeps the SHA-256 hash as a suppression entry.
 * Unconfirmed rows are purged after seven days.
 */
export const newsletterSubscribers = pgTable(
  "prepkit_newsletter_subscribers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email"),
    emailHash: text("email_hash").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status")
      .$type<import("@/lib/prepkit/growth").NewsletterStatus>()
      .notNull()
      .default("pending"),
    locale: text("locale").notNull().default("en"),
    source: text("source")
      .$type<import("@/lib/prepkit/growth").NewsletterSource>()
      .notNull(),
    frequency: text("frequency")
      .$type<import("@/lib/prepkit/growth").NewsletterFrequency>()
      .notNull()
      .default("weekly"),
    consentVersion: text("consent_version").notNull(),
    consentedAt: timestamp("consented_at", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    confirmationSentAt: timestamp("confirmation_sent_at", {
      withTimezone: true,
      precision: 3,
    }),
    confirmedAt: timestamp("confirmed_at", {
      withTimezone: true,
      precision: 3,
    }),
    unsubscribedAt: timestamp("unsubscribed_at", {
      withTimezone: true,
      precision: 3,
    }),
    tokenVersion: integer("token_version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_newsletter_status_idx").on(t.status, t.consentedAt),
    check(
      "prepkit_newsletter_status_check",
      sql`${t.status} in ('pending','confirmed','unsubscribed')`,
    ),
    check(
      "prepkit_newsletter_values_check",
      sql`${t.locale} in ('en','es','fr','de','ar','ru','zh','ja') and ${t.source} in ('home','detail','interview_report','newsletter_page','member_settings') and ${t.frequency} in ('weekly','monthly') and ${t.tokenVersion} > 0 and ${t.emailHash} ~ '^[0-9a-f]{64}$' and length(${t.consentVersion}) between 1 and 40`,
    ),
    check(
      "prepkit_newsletter_state_check",
      sql`(${t.status} = 'pending' and ${t.email} is not null and ${t.confirmedAt} is null and ${t.unsubscribedAt} is null) or (${t.status} = 'confirmed' and ${t.email} is not null and ${t.confirmedAt} is not null and ${t.unsubscribedAt} is null) or (${t.status} = 'unsubscribed' and ${t.email} is null and ${t.unsubscribedAt} is not null)`,
    ),
    check(
      "prepkit_newsletter_email_check",
      sql`${t.email} is null or (${t.email} = lower(trim(${t.email})) and length(${t.email}) between 3 and 320)`,
    ),
  ],
);

/**
 * Prompt 41: append-only proof of newsletter consent changes. It stores the
 * subscriber id, action, consent text version, source, and time; never the
 * address. A trigger rejects UPDATE and DELETE.
 */
export const newsletterConsentEvents = pgTable(
  "prepkit_newsletter_consent_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    // No FK: consent proof outlives purged rows and holds no address.
    subscriberId: uuid("subscriber_id").notNull(),
    action: text("action").notNull(),
    source: text("source").notNull(),
    consentVersion: text("consent_version").notNull(),
    locale: text("locale").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_newsletter_consent_subscriber_idx").on(
      t.subscriberId,
      t.createdAt,
    ),
    index("prepkit_newsletter_consent_action_idx").on(t.action, t.createdAt),
    check(
      "prepkit_newsletter_consent_action_check",
      sql`${t.action} in ('requested','confirmed','preferences_updated','unsubscribed')`,
    ),
  ],
);

/**
 * Prompt 41: optional, admin-entered newsletter sponsor. The newsletter
 * template renders the slot only for an active row with a disclosure; with
 * no row it renders nothing. Sponsorship sales stay v2 documentation.
 */
export const newsletterSponsors = pgTable(
  "prepkit_newsletter_sponsors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    disclosure: text("disclosure").notNull(),
    startsAt: timestamp("starts_at", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    endsAt: timestamp("ends_at", {
      withTimezone: true,
      precision: 3,
    }).notNull(),
    createdBy: uuid("created_by").notNull(),
    retiredAt: timestamp("retired_at", { withTimezone: true, precision: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_newsletter_sponsors_window_idx").on(t.startsAt, t.endsAt),
    check(
      "prepkit_newsletter_sponsors_values_check",
      sql`length(trim(${t.name})) between 1 and 120 and ${t.url} ~ '^https://' and length(${t.url}) <= 2048 and length(trim(${t.disclosure})) between 3 and 300 and ${t.endsAt} > ${t.startsAt}`,
    ),
  ],
);

/**
 * Prompt 41: first-party, consented product analytics. Each row is one
 * allow-listed event with bounded enum properties, an optional random
 * per-tab journey id, a channel bucket, and a referrer host. It never holds
 * an email, provider key, token, interview text, search text, or full URL.
 * Rows are purged after 180 days.
 */
export const analyticsEvents = pgTable(
  "prepkit_analytics_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    journeyId: uuid("journey_id"),
    locale: text("locale"),
    channel: text("channel"),
    campaign: text("campaign"),
    referrerHost: text("referrer_host"),
    props: jsonb("props")
      .$type<Record<string, string | number | boolean>>()
      .notNull()
      .default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true, precision: 3 })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_analytics_events_name_idx").on(t.name, t.occurredAt),
    index("prepkit_analytics_events_time_idx").on(t.occurredAt),
    check(
      "prepkit_analytics_events_values_check",
      sql`${t.name} ~ '^[a-z][a-z_]{2,39}$' and (${t.locale} is null or ${t.locale} in ('en','es','fr','de','ar','ru','zh','ja')) and (${t.channel} is null or ${t.channel} ~ '^[a-z]{1,16}$') and (${t.campaign} is null or ${t.campaign} ~ '^[a-z0-9][a-z0-9_-]{0,31}$') and (${t.referrerHost} is null or ${t.referrerHost} ~ '^[a-z0-9.-]{1,64}$') and jsonb_typeof(${t.props}) = 'object' and length(${t.props}::text) <= 1024`,
    ),
  ],
);

export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect;
export type NewsletterSponsor = typeof newsletterSponsors.$inferSelect;
export type AnalyticsEventRow = typeof analyticsEvents.$inferSelect;

/** Member support is a separate PrepKit aggregate; unknown inbound senders have no owner. */
export const supportTickets = pgTable(
  "prepkit_support_tickets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    publicId: text("public_id").notNull().unique(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    userEmail: text("user_email").notNull(),
    locale: text("locale").notNull().default("en"),
    subject: text("subject").notNull(),
    category: text("category")
      .$type<
        typeof import("@/lib/prepkit/support").SUPPORT_CATEGORIES[number]
      >()
      .notNull(),
    status: text("status")
      .$type<import("@/lib/prepkit/support").SupportStatus>()
      .notNull()
      .default("awaiting_staff"),
    priority: text("priority")
      .$type<"low" | "normal" | "high">()
      .notNull()
      .default("normal"),
    assignedStaffId: uuid("assigned_staff_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_support_owner_activity_idx").on(t.userId, t.lastMessageAt),
    index("prepkit_support_status_activity_idx").on(t.status, t.lastMessageAt),
    check(
      "prepkit_support_status_check",
      sql`${t.status} in ('open','awaiting_staff','awaiting_member','resolved','closed')`,
    ),
    check(
      "prepkit_support_category_check",
      sql`${t.category} in ('account','billing','content_issue','bug','feature_request','other')`,
    ),
    check(
      "prepkit_support_priority_check",
      sql`${t.priority} in ('low','normal','high')`,
    ),
    check(
      "prepkit_support_locale_check",
      sql`${t.locale} in ('en','es','fr','de','ar','ru','zh','ja')`,
    ),
    check(
      "prepkit_support_subject_check",
      sql`length(${t.subject}) between 5 and 120`,
    ),
  ],
);
export const supportMessages = pgTable(
  "prepkit_support_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorType: text("author_type")
      .$type<"member" | "staff" | "system">()
      .notNull(),
    authorId: uuid("author_id").references(() => users.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    source: text("source").$type<"web" | "email">().notNull(),
    emailMessageId: text("email_message_id").unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("prepkit_support_message_thread_idx").on(
      t.ticketId,
      t.createdAt,
      t.id,
    ),
    check(
      "prepkit_support_author_check",
      sql`${t.authorType} in ('member','staff','system')`,
    ),
    check("prepkit_support_source_check", sql`${t.source} in ('web','email')`),
    check(
      "prepkit_support_body_check",
      sql`length(${t.body}) between 1 and 5000`,
    ),
  ],
);
export const supportDeliveries = pgTable(
  "prepkit_support_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => supportMessages.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<
        "created_inbox" | "created_member" | "staff_reply" | "member_reply"
      >()
      .notNull(),
    emailMessageId: text("email_message_id").notNull().unique(),
    providerId: text("provider_id"),
    state: text("state")
      .$type<"pending" | "sending" | "sent" | "failed">()
      .notNull()
      .default("pending"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    firstAttemptAt: timestamp("first_attempt_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_support_delivery_once_idx").on(t.messageId, t.kind),
    index("prepkit_support_delivery_pending_idx").on(t.sentAt, t.nextAttemptAt),
  ],
);
export const supportReceipts = pgTable("prepkit_support_receipts", {
  id: text("id").primaryKey(),
  emailId: text("email_id").notNull().unique(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  processedAt: timestamp("processed_at", { withTimezone: true }),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
/** No content or addresses in immutable request/audit evidence. */
export const supportEvents = pgTable(
  "prepkit_support_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    ticketId: uuid("ticket_id").notNull(),
    action: text("action").notNull(),
    inputHash: text("input_hash").notNull(),
    changes: jsonb("changes")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("prepkit_support_request_once_idx").on(t.actorId, t.requestId),
    index("prepkit_support_actor_activity_idx").on(t.actorId, t.createdAt),
  ],
);
