import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const profiles = sqliteTable(
  "profiles",
  {
    id: text("id").primaryKey(),
    authUserId: text("auth_user_id"),
    verifiedEmail: text("verified_email"),
    displayName: text("display_name"),
    preferencesJson: text("preferences_json"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("profiles_auth_user_id_unique").on(t.authUserId)],
);

export const guestSessions = sqliteTable(
  "guest_sessions",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").references(() => profiles.id, {
      onDelete: "set null",
    }),
    draftJson: text("draft_json"),
    expiresAt: text("expires_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("guest_sessions_profile_idx").on(t.profileId)],
);

export const plans = sqliteTable(
  "plans",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").references(() => profiles.id, {
      onDelete: "cascade",
    }),
    guestSessionId: text("guest_session_id").references(
      () => guestSessions.id,
      { onDelete: "cascade" },
    ),
    kind: text("kind", { enum: ["workout", "meal"] }).notNull(),
    contentJson: text("content_json").notNull(),
    locked: integer("locked", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("plans_profile_kind_idx").on(t.profileId, t.kind),
    index("plans_guest_kind_idx").on(t.guestSessionId, t.kind),
  ],
);

export const subscriptions = sqliteTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").references(() => profiles.id, {
      onDelete: "cascade",
    }),
    guestSessionId: text("guest_session_id").references(
      () => guestSessions.id,
      { onDelete: "set null" },
    ),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    stripePriceId: text("stripe_price_id"),
    billingMode: text("billing_mode", { enum: ["live", "test"] })
      .notNull()
      .default("live"),
    status: text("status").notNull().default("none"),
    currentPeriodEnd: text("current_period_end"),
    cancelAtPeriodEnd: integer("cancel_at_period_end", { mode: "boolean" })
      .notNull()
      .default(false),
    cancelAt: text("cancel_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("subscriptions_stripe_subscription_unique").on(
      t.stripeSubscriptionId,
    ),
    index("subscriptions_profile_status_idx").on(t.profileId, t.status),
    index("subscriptions_guest_status_idx").on(t.guestSessionId, t.status),
  ],
);

export const accessGrants = sqliteTable(
  "access_grants",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").notNull().references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["qa", "qa_payment"] }).notNull(),
    note: text("note"),
    expiresAt: text("expires_at"),
    createdBy: text("created_by").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("access_grants_profile_kind_unique").on(t.profileId, t.kind),
    index("access_grants_profile_idx").on(t.profileId),
  ],
);

export const testerInvites = sqliteTable(
  "tester_invites",
  {
    id: text("id").primaryKey(),
    tokenHash: text("token_hash").notNull(),
    campaign: text("campaign").notNull(),
    issuedBy: text("issued_by").notNull(),
    redeemBy: text("redeem_by").notNull(),
    redeemedAt: text("redeemed_at"),
    redeemedProfileId: text("redeemed_profile_id").references(() => profiles.id, { onDelete: "set null" }),
    accessExpiresAt: text("access_expires_at"),
    permanentAccess: integer("permanent_access", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [uniqueIndex("tester_invites_token_hash_unique").on(t.tokenHash), index("tester_invites_campaign_idx").on(t.campaign)],
);

export const stripeWebhookEvents = sqliteTable("stripe_webhook_events", {
  id: text("id").primaryKey(),
  eventType: text("event_type").notNull(),
  processedAt: text("processed_at")
    .notNull()
    .default(sql`CURRENT_TIMESTAMP`),
});

export const checkins = sqliteTable(
  "checkins",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id").references(() => profiles.id, {
      onDelete: "cascade",
    }),
    guestSessionId: text("guest_session_id").references(
      () => guestSessions.id,
      { onDelete: "cascade" },
    ),
    kind: text("kind").notNull(),
    payloadJson: text("payload_json").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("checkins_profile_created_idx").on(t.profileId, t.createdAt)],
);

export const favoriteStores = sqliteTable(
  "favorite_stores",
  {
    id: text("id").primaryKey(),
    profileId: text("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    locationLabel: text("location_label"),
    loyaltyProgram: text("loyalty_program"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("favorite_stores_profile_idx").on(t.profileId)],
);

export const productEvents = sqliteTable(
  "product_events",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    anonymousId: text("anonymous_id"),
    profileId: text("profile_id").references(() => profiles.id, {
      onDelete: "cascade",
    }),
    environment: text("environment").notNull().default("production"),
    acquisitionSource: text("acquisition_source"),
    campaign: text("campaign"),
    deviceClass: text("device_class"),
    appVersion: text("app_version").notNull(),
    metadataJson: text("metadata_json"),
    occurredAt: text("occurred_at").notNull(),
    createdAt: text("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("product_events_name_time_idx").on(t.name, t.occurredAt),
    index("product_events_profile_time_idx").on(t.profileId, t.occurredAt),
    index("product_events_anonymous_time_idx").on(t.anonymousId, t.occurredAt),
    index("product_events_source_time_idx").on(t.acquisitionSource, t.occurredAt),
  ],
);
