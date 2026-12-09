import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    ownerUserId: uuid("owner_user_id").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("organizations_slug_uidx").on(table.slug)],
);

export const organizationMembers = pgTable(
  "organization_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("organization_members_org_user_uidx").on(table.organizationId, table.userId),
    index("organization_members_user_idx").on(table.userId),
  ],
);

export const dataSources = pgTable(
  "data_sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    publisher: text("publisher").notNull(),
    sourceUrl: text("source_url").notNull(),
    sourceType: text("source_type").notNull(),
    status: text("status").notNull().default("discovered"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (table) => [index("data_sources_org_idx").on(table.organizationId)],
);

export const sourceDocuments = pgTable(
  "source_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    dataSourceId: uuid("data_source_id").notNull().references(() => dataSources.id, { onDelete: "restrict" }),
    organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sourceUrl: text("source_url").notNull(),
    checksumSha256: text("checksum_sha256"),
    reportingPeriodStart: timestamp("reporting_period_start", { withTimezone: true }),
    reportingPeriodEnd: timestamp("reporting_period_end", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    ingestedAt: timestamp("ingested_at", { withTimezone: true }),
    ingestionStatus: text("ingestion_status").notNull().default("discovered"),
    validationStatus: text("validation_status").notNull().default("unverified"),
    createdBy: uuid("created_by"),
    createdAt: createdAt(),
  },
  (table) => [index("source_documents_source_idx").on(table.dataSourceId)],
);

export const energyObservations = pgTable(
  "energy_observations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    sourceDocumentId: uuid("source_document_id").notNull().references(() => sourceDocuments.id, { onDelete: "restrict" }),
    geography: text("geography").notNull(),
    metricKey: text("metric_key").notNull(),
    metricValue: numeric("metric_value", { precision: 20, scale: 6 }).notNull(),
    unit: text("unit").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    dataStatus: text("data_status").notNull().default("historical"),
    qualityStatus: text("quality_status").notNull().default("unverified"),
    createdAt: createdAt(),
  },
  (table) => [
    index("energy_observations_org_period_idx").on(table.organizationId, table.periodStart),
    index("energy_observations_metric_idx").on(table.metricKey, table.geography),
  ],
);


export const publicEnergyFacts = pgTable(
  "public_energy_facts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sourceDocumentId: uuid("source_document_id").notNull().references(() => sourceDocuments.id, { onDelete: "restrict" }),
    metricKey: text("metric_key").notNull(),
    metricLabel: text("metric_label").notNull(),
    geography: text("geography").notNull().default("Kenya"),
    category: text("category"),
    metricValue: numeric("metric_value", { precision: 20, scale: 6 }).notNull(),
    unit: text("unit").notNull(),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    dataStatus: text("data_status").notNull().default("historical"),
    qualityStatus: text("quality_status").notNull().default("validated"),
    sourcePage: integer("source_page"),
    sourceNote: text("source_note"),
    createdAt: createdAt(),
  },
  (table) => [
    index("public_energy_facts_metric_period_idx").on(table.metricKey, table.periodStart, table.periodEnd),
    index("public_energy_facts_geo_idx").on(table.geography, table.metricKey),
  ],
);

export const infrastructureAssets = pgTable(
  "infrastructure_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    assetType: text("asset_type").notNull(),
    name: text("name").notNull(),
    externalReference: text("external_reference"),
    latitude: numeric("latitude", { precision: 10, scale: 7 }),
    longitude: numeric("longitude", { precision: 10, scale: 7 }),
    properties: jsonb("properties").$type<Record<string, unknown>>().notNull().default({}),
    verified: boolean("verified").notNull().default(false),
    sourceDocumentId: uuid("source_document_id").references(() => sourceDocuments.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (table) => [index("infrastructure_assets_org_type_idx").on(table.organizationId, table.assetType)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").notNull(),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: uuid("resource_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (table) => [index("audit_logs_org_created_idx").on(table.organizationId, table.createdAt)],
);
