var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  DEFAULT_USER_PREFERENCES: () => DEFAULT_USER_PREFERENCES,
  agentRuns: () => agentRuns,
  agents: () => agents,
  automationRuns: () => automationRuns,
  automations: () => automations,
  conversations: () => conversations,
  conversationsRelations: () => conversationsRelations,
  integrations: () => integrations,
  marketplaceInstalls: () => marketplaceInstalls,
  marketplaceItems: () => marketplaceItems,
  mediaAssets: () => mediaAssets,
  mediaAssetsRelations: () => mediaAssetsRelations,
  memories: () => memories,
  memoriesRelations: () => memoriesRelations,
  messages: () => messages,
  messagesRelations: () => messagesRelations,
  notifications: () => notifications,
  paymentHistory: () => paymentHistory,
  paymentHistoryRelations: () => paymentHistoryRelations,
  planConfigs: () => planConfigs,
  projects: () => projects,
  stripeWebhookEvents: () => stripeWebhookEvents,
  subscriptions: () => subscriptions,
  subscriptionsRelations: () => subscriptionsRelations,
  usageLogs: () => usageLogs,
  userSubscriptions: () => userSubscriptions,
  users: () => users,
  usersRelations: () => usersRelations,
  workspaceFiles: () => workspaceFiles,
  workspaceFilesRelations: () => workspaceFilesRelations
});
import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
var DEFAULT_USER_PREFERENCES, users, conversations, messages, memories, mediaAssets, workspaceFiles, projects, agents, agentRuns, automations, automationRuns, notifications, integrations, marketplaceItems, marketplaceInstalls, userSubscriptions, usageLogs, subscriptions, paymentHistory, stripeWebhookEvents, planConfigs, usersRelations, subscriptionsRelations, paymentHistoryRelations, conversationsRelations, messagesRelations, memoriesRelations, workspaceFilesRelations, mediaAssetsRelations;
var init_schema = __esm({
  "src/db/schema.ts"() {
    DEFAULT_USER_PREFERENCES = {
      responseTone: "equilibrado",
      responseLanguage: "pt-BR",
      defaultModel: "gemini-4-hydrogen",
      accentColor: "electric",
      voiceName: "Kore",
      autoReadResponses: false,
      speechRate: 1,
      memoryEnabled: true,
      customInstructions: ""
    };
    users = pgTable("users", {
      id: serial("id").primaryKey(),
      uid: text("uid").notNull().unique(),
      email: text("email").notNull(),
      passwordHash: text("password_hash").default("").notNull(),
      displayName: text("display_name").default("Usu\xE1rio").notNull(),
      avatarUrl: text("avatar_url").default("").notNull(),
      role: text("role").default("user").notNull(),
      preferences: jsonb("preferences").$type().default(DEFAULT_USER_PREFERENCES).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    conversations = pgTable("conversations", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      title: text("title").notNull(),
      activeTool: text("active_tool").default("chat").notNull(),
      model: text("model").default("gemini-4-hydrogen").notNull(),
      pinned: boolean("pinned").default(false).notNull(),
      archived: boolean("archived").default(false).notNull(),
      locked: boolean("locked").default(false).notNull(),
      projectName: text("project_name").default("").notNull(),
      shareToken: text("share_token").default("").notNull(),
      contextSummary: text("context_summary").default("").notNull(),
      summarizedUpToMessageId: integer("summarized_up_to_message_id").default(0).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    messages = pgTable(
      "messages",
      {
        id: serial("id").primaryKey(),
        conversationId: integer("conversation_id").references(() => conversations.id, { onDelete: "cascade" }).notNull(),
        userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
        role: text("role").notNull(),
        content: text("content").notNull(),
        toolUsed: text("tool_used").default("chat").notNull(),
        attachments: jsonb("attachments").$type().default([]).notNull(),
        sources: jsonb("sources").$type().default([]).notNull(),
        generatedImages: jsonb("generated_images").$type().default([]).notNull(),
        isPartial: boolean("is_partial").default(false).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull()
      },
      (table) => [
        index("messages_conv_id_id_idx").on(table.conversationId, table.id),
        index("messages_user_id_created_at_idx").on(table.userId, table.createdAt)
      ]
    );
    memories = pgTable("memories", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      content: text("content").notNull(),
      category: text("category").default("geral").notNull(),
      projectName: text("project_name").default("").notNull(),
      sourceConversationId: integer("source_conversation_id"),
      active: boolean("active").default(true).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    mediaAssets = pgTable(
      "media_assets",
      {
        id: serial("id").primaryKey(),
        userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
        conversationId: integer("conversation_id").references(() => conversations.id, {
          onDelete: "set null"
        }),
        messageId: integer("message_id"),
        accessToken: text("access_token").notNull(),
        kind: text("kind").default("attachment").notNull(),
        filename: text("filename").default("arquivo").notNull(),
        mimeType: text("mime_type").default("application/octet-stream").notNull(),
        sizeBytes: integer("size_bytes").default(0).notNull(),
        sha256: text("sha256").default("").notNull(),
        dataBase64: text("data_base64").notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("media_assets_access_token_uidx").on(table.accessToken),
        index("media_assets_user_created_idx").on(table.userId, table.createdAt),
        index("media_assets_user_sha256_idx").on(table.userId, table.sha256),
        index("media_assets_conv_id_idx").on(table.conversationId)
      ]
    );
    workspaceFiles = pgTable(
      "workspace_files",
      {
        id: serial("id").primaryKey(),
        userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
        conversationId: integer("conversation_id"),
        projectName: text("project_name").default("Projeto Principal").notNull(),
        folderPath: text("folder_path").default("/").notNull(),
        filename: text("filename").notNull(),
        mimeType: text("mime_type").default("text/plain").notNull(),
        language: text("language").default("text").notNull(),
        content: text("content").notNull(),
        isBinary: boolean("is_binary").default(false).notNull(),
        sizeBytes: integer("size_bytes").default(0).notNull(),
        mediaAssetId: integer("media_asset_id").references(() => mediaAssets.id, {
          onDelete: "set null"
        }),
        mediaUrl: text("media_url").default("").notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull()
      },
      (table) => [
        index("workspace_files_user_updated_idx").on(table.userId, table.updatedAt),
        index("workspace_files_media_asset_idx").on(table.mediaAssetId)
      ]
    );
    projects = pgTable("projects", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      name: text("name").notNull(),
      description: text("description").default("").notNull(),
      status: text("status").default("ativo").notNull(),
      targetStack: text("target_stack").default("Web / Full-Stack").notNull(),
      instructions: text("instructions").default("").notNull(),
      tasks: jsonb("tasks").$type().default([]).notNull(),
      pinned: boolean("pinned").default(false).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    agents = pgTable("agents", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      name: text("name").notNull(),
      role: text("role").notNull(),
      description: text("description").default("").notNull(),
      systemPrompt: text("system_prompt").notNull(),
      modelId: text("model_id").default("gemini-4-hydrogen").notNull(),
      allowedTools: jsonb("allowed_tools").$type().default([]).notNull(),
      accentColor: text("accent_color").default("blue").notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    agentRuns = pgTable("agent_runs", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      goal: text("goal").notNull(),
      projectName: text("project_name").default("").notNull(),
      agentIds: jsonb("agent_ids").$type().default([]).notNull(),
      steps: jsonb("steps").$type().default([]).notNull(),
      finalSummary: text("final_summary").default("").notNull(),
      status: text("status").default("completed").notNull(),
      durationMs: integer("duration_ms").default(0).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull()
    });
    automations = pgTable("automations", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      name: text("name").notNull(),
      description: text("description").default("").notNull(),
      prompt: text("prompt").notNull(),
      modelId: text("model_id").default("gemini-4-hydrogen").notNull(),
      agentId: integer("agent_id"),
      projectName: text("project_name").default("").notNull(),
      integrationId: integer("integration_id"),
      scheduleType: text("schedule_type").default("interval").notNull(),
      intervalMinutes: integer("interval_minutes").default(60).notNull(),
      nextRunAt: timestamp("next_run_at"),
      lastRunAt: timestamp("last_run_at"),
      status: text("status").default("active").notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    automationRuns = pgTable("automation_runs", {
      id: serial("id").primaryKey(),
      automationId: integer("automation_id").references(() => automations.id, { onDelete: "cascade" }).notNull(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      status: text("status").default("success").notNull(),
      outputText: text("output_text").default("").notNull(),
      errorMessage: text("error_message").default("").notNull(),
      durationMs: integer("duration_ms").default(0).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull()
    });
    notifications = pgTable("notifications", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      title: text("title").notNull(),
      body: text("body").notNull(),
      kind: text("kind").default("reminder").notNull(),
      isRead: boolean("is_read").default(false).notNull(),
      linkView: text("link_view").default("automation").notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull()
    });
    integrations = pgTable("integrations", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      name: text("name").notNull(),
      providerType: text("provider_type").default("rest_api").notNull(),
      endpointUrl: text("endpoint_url").notNull(),
      httpMethod: text("http_method").default("POST").notNull(),
      headersEncrypted: text("headers_encrypted").default("").notNull(),
      headerKeys: jsonb("header_keys").$type().default([]).notNull(),
      description: text("description").default("").notNull(),
      active: boolean("active").default(true).notNull(),
      lastStatus: text("last_status").default("N\xE3o testado").notNull(),
      lastTestedAt: timestamp("last_tested_at"),
      createdAt: timestamp("created_at").defaultNow().notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    marketplaceItems = pgTable("marketplace_items", {
      id: serial("id").primaryKey(),
      slug: text("slug").notNull().unique(),
      authorUserId: integer("author_user_id"),
      authorName: text("author_name").default("KASH Oficial").notNull(),
      title: text("title").notNull(),
      description: text("description").notNull(),
      kind: text("kind").notNull(),
      category: text("category").default("Produtividade").notNull(),
      configJson: jsonb("config_json").$type().default({}).notNull(),
      installCount: integer("install_count").default(0).notNull(),
      isOfficial: boolean("is_official").default(true).notNull(),
      published: boolean("published").default(true).notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull()
    });
    marketplaceInstalls = pgTable("marketplace_installs", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      itemId: integer("item_id").references(() => marketplaceItems.id, { onDelete: "cascade" }).notNull(),
      localEntityType: text("local_entity_type").default("agent").notNull(),
      localEntityId: integer("local_entity_id"),
      installedAt: timestamp("installed_at").defaultNow().notNull()
    });
    userSubscriptions = pgTable("user_subscriptions", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
      planId: text("plan_id").default("free").notNull(),
      status: text("status").default("active").notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    usageLogs = pgTable("usage_logs", {
      id: serial("id").primaryKey(),
      userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
      actionType: text("action_type").notNull(),
      modelId: text("model_id").default("gemini-4-hydrogen").notNull(),
      inputTokens: integer("input_tokens").default(0).notNull(),
      outputTokens: integer("output_tokens").default(0).notNull(),
      estimatedCostUsd: integer("estimated_cost_micros").default(0).notNull(),
      detail: text("detail").default("").notNull(),
      createdAt: timestamp("created_at").defaultNow().notNull()
    });
    subscriptions = pgTable(
      "subscriptions",
      {
        id: serial("id").primaryKey(),
        userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
        stripeCustomerId: text("stripe_customer_id").default("").notNull(),
        stripeSubscriptionId: text("stripe_subscription_id"),
        stripePriceId: text("stripe_price_id").default("").notNull(),
        plan: text("plan").default("free").notNull(),
        billingInterval: text("billing_interval").default("none").notNull(),
        status: text("status").default("active").notNull(),
        currentPeriodStart: timestamp("current_period_start"),
        currentPeriodEnd: timestamp("current_period_end"),
        cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("subscriptions_user_id_uidx").on(table.userId),
        uniqueIndex("subscriptions_stripe_sub_id_uidx").on(table.stripeSubscriptionId),
        index("subscriptions_stripe_customer_id_idx").on(table.stripeCustomerId),
        index("subscriptions_status_idx").on(table.status)
      ]
    );
    paymentHistory = pgTable(
      "payment_history",
      {
        id: serial("id").primaryKey(),
        userId: integer("user_id").references(() => users.id, { onDelete: "cascade" }).notNull(),
        stripeInvoiceId: text("stripe_invoice_id").notNull(),
        amount: integer("amount").default(0).notNull(),
        currency: text("currency").default("brl").notNull(),
        status: text("status").default("paid").notNull(),
        invoiceUrl: text("invoice_url").default("").notNull(),
        failureReason: text("failure_reason").default("").notNull(),
        paidAt: timestamp("paid_at"),
        createdAt: timestamp("created_at").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("payment_history_stripe_invoice_id_uidx").on(table.stripeInvoiceId),
        index("payment_history_user_id_idx").on(table.userId),
        index("payment_history_status_idx").on(table.status)
      ]
    );
    stripeWebhookEvents = pgTable(
      "stripe_webhook_events",
      {
        id: serial("id").primaryKey(),
        stripeEventId: text("stripe_event_id").notNull(),
        eventType: text("event_type").notNull(),
        payloadSummary: jsonb("payload_summary").$type().default({}).notNull(),
        processedAt: timestamp("processed_at").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("stripe_webhook_events_event_id_uidx").on(table.stripeEventId),
        index("stripe_webhook_events_type_idx").on(table.eventType)
      ]
    );
    planConfigs = pgTable("plan_configs", {
      id: text("id").primaryKey(),
      name: text("name").notNull(),
      audience: text("audience").notNull(),
      monthlyPriceCents: integer("monthly_price_cents").default(0).notNull(),
      annualPriceCents: integer("annual_price_cents").default(0).notNull(),
      currency: text("currency").default("brl").notNull(),
      stripePriceIdMonthly: text("stripe_price_id_monthly").default("").notNull(),
      stripePriceIdAnnual: text("stripe_price_id_annual").default("").notNull(),
      dailyMessages: integer("daily_messages").notNull(),
      dailyImages: integer("daily_images").notNull(),
      dailyVideos: integer("daily_videos").default(5).notNull(),
      monthlyTokens: integer("monthly_tokens").notNull(),
      maxAgents: integer("max_agents").notNull(),
      maxAutomations: integer("max_automations").notNull(),
      storageLimitMb: integer("storage_limit_mb").notNull(),
      allowedFeatures: jsonb("allowed_features").$type().default([]).notNull(),
      features: jsonb("features").$type().default([]).notNull(),
      updatedAt: timestamp("updated_at").defaultNow().notNull()
    });
    usersRelations = relations(users, ({ many, one }) => ({
      conversations: many(conversations),
      memories: many(memories),
      workspaceFiles: many(workspaceFiles),
      projects: many(projects),
      agents: many(agents),
      automations: many(automations),
      integrations: many(integrations),
      notifications: many(notifications),
      subscription: one(userSubscriptions),
      billingSubscription: one(subscriptions),
      payments: many(paymentHistory)
    }));
    subscriptionsRelations = relations(subscriptions, ({ one }) => ({
      user: one(users, {
        fields: [subscriptions.userId],
        references: [users.id]
      })
    }));
    paymentHistoryRelations = relations(paymentHistory, ({ one }) => ({
      user: one(users, {
        fields: [paymentHistory.userId],
        references: [users.id]
      })
    }));
    conversationsRelations = relations(conversations, ({ one, many }) => ({
      user: one(users, {
        fields: [conversations.userId],
        references: [users.id]
      }),
      messages: many(messages)
    }));
    messagesRelations = relations(messages, ({ one }) => ({
      conversation: one(conversations, {
        fields: [messages.conversationId],
        references: [conversations.id]
      }),
      user: one(users, {
        fields: [messages.userId],
        references: [users.id]
      })
    }));
    memoriesRelations = relations(memories, ({ one }) => ({
      user: one(users, {
        fields: [memories.userId],
        references: [users.id]
      })
    }));
    workspaceFilesRelations = relations(workspaceFiles, ({ one }) => ({
      user: one(users, {
        fields: [workspaceFiles.userId],
        references: [users.id]
      }),
      mediaAsset: one(mediaAssets, {
        fields: [workspaceFiles.mediaAssetId],
        references: [mediaAssets.id]
      })
    }));
    mediaAssetsRelations = relations(mediaAssets, ({ one }) => ({
      user: one(users, {
        fields: [mediaAssets.userId],
        references: [users.id]
      })
    }));
  }
});

// server.ts
import "dotenv/config";
import express from "express";
import path2 from "node:path";
import fs2 from "node:fs";
import crypto4 from "node:crypto";
import { and as and8, desc as desc7, eq as eq10, asc as asc2, gte as gte2, lt as lt2, sql as sql4 } from "drizzle-orm";

// src/db/index.ts
init_schema();
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
var TRANSIENT_PG_CODES = /* @__PURE__ */ new Set([
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "57P01",
  "57P02",
  "57P03",
  "08001",
  "08003",
  "08006"
]);
function isTransientPgError(err) {
  if (!err || typeof err !== "object") return false;
  const record = err;
  const code = typeof record.code === "string" ? record.code.toUpperCase() : "";
  if (code && TRANSIENT_PG_CODES.has(code)) return true;
  const message = typeof record.message === "string" ? record.message.toLowerCase() : "";
  if (message.includes("connection terminated unexpectedly") || message.includes("client has encountered a connection error") || message.includes("not queryable") || message.includes("connection reset") || message.includes("socket hang up") || message.includes("terminating connection due to administrator command") || message.includes("the database system is starting up")) {
    return true;
  }
  if (record.cause && record.cause !== err) {
    return isTransientPgError(record.cause);
  }
  return false;
}
var createPool = () => {
  if (!global._postgresPool) {
    const poolInstance = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15e3,
      idleTimeoutMillis: 1e4,
      allowExitOnIdle: true,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5e3
    });
    poolInstance.on("error", (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (isTransientPgError(err)) {
        console.warn(`[SQL pool] Idle client connection recycled: ${msg}`);
        return;
      }
      console.error(`[SQL pool] Idle client error: ${msg}`);
    });
    const rawQuery = poolInstance.query.bind(poolInstance);
    poolInstance.query = ((...args) => {
      const lastArg = args[args.length - 1];
      if (typeof lastArg === "function") {
        return rawQuery(...args);
      }
      const firstArg = args[0];
      const sqlText = typeof firstArg === "string" ? firstArg : firstArg && typeof firstArg === "object" && "text" in firstArg ? String(firstArg.text || "") : "";
      const isReadOnlySql = /^\s*(select|with|show|explain)\b/i.test(sqlText);
      return rawQuery(...args).catch(async (err) => {
        if (isReadOnlySql && isTransientPgError(err)) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          return rawQuery(...args);
        }
        throw err;
      });
    });
    global._postgresPool = poolInstance;
  }
  return global._postgresPool;
};
var pool = createPool();
var db = drizzle(pool, { schema: schema_exports });

// server.ts
init_schema();

// src/lib/firebase-admin.ts
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "intrepid-reach-t91ww",
  appId: "1:277247589702:web:eeb5696f5914e6f71b3947",
  apiKey: "AIzaSyDPg7-zn5pUkwlH_269fuRXnNM6bUdhPm8",
  authDomain: "intrepid-reach-t91ww.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-kashia-f51ac15a-e6ef-4603-96ed-99a2ebe68038",
  storageBucket: "intrepid-reach-t91ww.firebasestorage.app",
  messagingSenderId: "277247589702",
  measurementId: "",
  oAuthClientId: "277247589702-t8mi5gqb0h9ech5b6s5glv3a3v8vq8nb.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/lib/firebase-admin.ts
if (!getApps().length) {
  initializeApp({
    projectId: firebase_applet_config_default.projectId
  });
}
var adminAuth = getAuth();

// src/middleware/auth.ts
import { eq } from "drizzle-orm";

// src/lib/session.ts
import crypto from "node:crypto";
var SESSION_TOKEN_PREFIX = "kash_v1.";
var SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1e3;
function resolveSessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const runtimeSeed = [
    process.env.SQL_PASSWORD,
    process.env.SQL_HOST,
    process.env.SQL_DB_NAME,
    process.env.GEMINI_API_KEY
  ].filter((v) => typeof v === "string" && v.trim().length > 0).join("|");
  if (runtimeSeed.length >= 16) {
    return crypto.createHmac("sha256", "kash-ia-session-signing-v1").update(runtimeSeed).digest("hex");
  }
  return crypto.randomBytes(32).toString("hex");
}
var SESSION_SECRET = resolveSessionSecret();
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function verifyPassword(password, storedHash) {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function signSessionToken(payload) {
  const body = {
    uid: payload.uid,
    email: payload.email,
    displayName: payload.displayName,
    exp: Date.now() + SESSION_TTL_MS
  };
  const encodedBody = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", SESSION_SECRET).update(encodedBody).digest("base64url");
  return `${SESSION_TOKEN_PREFIX}${encodedBody}.${signature}`;
}
function verifySessionToken(token) {
  if (!token.startsWith(SESSION_TOKEN_PREFIX)) return null;
  const rest = token.slice(SESSION_TOKEN_PREFIX.length);
  const dotIdx = rest.indexOf(".");
  if (dotIdx <= 0) return null;
  const encodedBody = rest.slice(0, dotIdx);
  const providedSig = rest.slice(dotIdx + 1);
  if (!encodedBody || !providedSig) return null;
  try {
    const expectedSig = crypto.createHmac("sha256", SESSION_SECRET).update(encodedBody).digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(encodedBody, "base64url").toString("utf8")
    );
    if (!parsed || typeof parsed.uid !== "string" || typeof parsed.email !== "string" || typeof parsed.exp !== "number" || parsed.exp <= Date.now()) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: parsed.email,
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "Usu\xE1rio",
      exp: parsed.exp
    };
  } catch {
    return null;
  }
}
var ENCRYPTION_KEY = crypto.createHash("sha256").update(`kash-secrets:${SESSION_SECRET}`).digest();
function encryptSecretJson(obj) {
  const entries = Object.entries(obj).filter(([k, v]) => k.trim() && v !== void 0);
  if (!entries.length) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
  const payload = JSON.stringify(Object.fromEntries(entries));
  const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}
function decryptSecretJson(stored) {
  if (!stored || !stored.includes(".")) return {};
  const parts = stored.split(".");
  if (parts.length !== 3) return {};
  try {
    const iv = Buffer.from(parts[0], "base64url");
    const tag = Buffer.from(parts[1], "base64url");
    const data = Buffer.from(parts[2], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

// src/middleware/auth.ts
init_schema();
var USER_CACHE_TTL_MS = 2e4;
var userCache = /* @__PURE__ */ new Map();
function invalidateUserCache(uid) {
  userCache.delete(uid);
}
async function getUserByUid(uid) {
  const cached = userCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }
  const [user] = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
  if (!user) return null;
  userCache.set(uid, {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS
  });
  return user;
}
async function getOrCreateUser(decoded) {
  const cached = userCache.get(decoded.uid);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }
  const email = decoded.email || `${decoded.uid}@user.local`;
  const fallbackName = decoded.name || email.split("@")[0] || "Usu\xE1rio KASH";
  const fallbackAvatar = decoded.picture || "";
  const [user] = await db.insert(users).values({
    uid: decoded.uid,
    email,
    displayName: fallbackName,
    avatarUrl: fallbackAvatar,
    preferences: DEFAULT_USER_PREFERENCES
  }).onConflictDoUpdate({
    target: users.uid,
    set: {
      email,
      updatedAt: /* @__PURE__ */ new Date()
    }
  }).returning();
  userCache.set(decoded.uid, {
    user,
    expiresAt: Date.now() + USER_CACHE_TTL_MS
  });
  return user;
}
async function authenticateBearerToken(token) {
  const trimmed = token.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("kash_v1.")) {
    const payload = verifySessionToken(trimmed);
    if (!payload) return null;
    return await getUserByUid(payload.uid);
  }
  const decodedToken = await adminAuth.verifyIdToken(trimmed);
  return await getOrCreateUser(decodedToken);
}
var requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "N\xE3o autorizado. Fa\xE7a login para acessar o KASH IA."
    });
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      error: "Token de autentica\xE7\xE3o ausente."
    });
  }
  if (token.startsWith("kash_v1.")) {
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({
        error: "Sess\xE3o expirada ou inv\xE1lida. Entre novamente."
      });
    }
    try {
      const dbUser = await getUserByUid(payload.uid);
      if (!dbUser) {
        return res.status(401).json({
          error: "Conta n\xE3o encontrada. Entre novamente."
        });
      }
      req.dbUser = dbUser;
      return next();
    } catch (error) {
      console.error("Erro ao validar sess\xE3o:", error);
      return res.status(500).json({ error: "Erro interno de autentica\xE7\xE3o." });
    }
  }
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decodedToken;
    req.dbUser = await getOrCreateUser(decodedToken);
    next();
  } catch (error) {
    console.error("Erro ao verificar token Firebase:", error);
    return res.status(401).json({
      error: "Sess\xE3o expirada ou inv\xE1lida. Entre novamente."
    });
  }
};

// src/lib/gemini.ts
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
var ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build"
    }
  }
});
var AVAILABLE_MODELS = [
  {
    id: "gemini-4-hydrogen",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel.LOW,
    label: "Gemini 4 Flash (Equilibrado)",
    description: "Gemini 4 \xE1gil \u2014 pensamento r\xE1pido no chat e equil\xEDbrio para tarefas complexas.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "gemini-4-hydrogen-thinking",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel.HIGH,
    label: "Gemini 4 \xB7 Racioc\xEDnio Profundo",
    description: "Pensamento avan\xE7ado (HIGH) para c\xF3digo complexo, matem\xE1tica, l\xF3gica e PDFs longos.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "gemini-4-hydrogen-xhigh",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel.XHIGH,
    label: "Gemini 4 \xB7 Racioc\xEDnio M\xE1ximo",
    description: "Pensamento m\xE1ximo (XHIGH) para arquitetura avan\xE7ada, pesquisa e problemas complexos.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "gemini-4-hydrogen-fast",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel.LOW,
    label: "Gemini 4 \xB7 Resposta \xC1gil",
    description: "Lat\xEAncia m\xEDnima mantendo a intelig\xEAncia da s\xE9rie Gemini 4.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "gemini-3.1-flash-lite",
    apiModel: "gemini-3.1-flash-lite",
    provider: "gemini",
    thinkingLevel: ThinkingLevel.MINIMAL,
    label: "Gemini 3.1 Flash Lite",
    description: "Ultra-r\xE1pido sem pausa de pensamento para respostas instant\xE2neas.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "anthropic/claude-haiku-5-5",
    apiModel: "claude-haiku-5-5",
    provider: "anthropic",
    label: "Claude Haiku",
    description: "Claude \xE1gil conectado \xE0 Central de Ferramentas KASH IA (at\xE9 15 usos/dia no plano Free).",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "anthropic/claude-sonnet-5-5",
    apiModel: "claude-sonnet-5-5",
    provider: "anthropic",
    label: "Claude Sonnet",
    description: "Anthropic Claude para c\xF3digo e textos conectado \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "anthropic/claude-opus-5-5",
    apiModel: "claude-opus-5-5",
    provider: "anthropic",
    label: "Claude Opus",
    description: "Claude topo de linha para engenharia avan\xE7ada e an\xE1lise profunda.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openai/gpt-4o-mini",
    apiModel: "gpt-4o-mini",
    provider: "openai",
    label: "OpenAI GPT-4o Mini",
    description: "Modelo OpenAI r\xE1pido conectado \xE0 Central de Ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openai/gpt-4.1-mini",
    apiModel: "gpt-4.1-mini",
    provider: "openai",
    label: "OpenAI GPT-4.1 Mini",
    description: "OpenAI de nova gera\xE7\xE3o \xE1gil e preciso para programa\xE7\xE3o e tarefas di\xE1rias.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openai/gpt-4o",
    apiModel: "gpt-4o",
    provider: "openai",
    label: "OpenAI GPT-4o",
    description: "Modelo OpenAI multimodal conectado \xE0 Central de Ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openai/gpt-4.1",
    apiModel: "gpt-4.1",
    provider: "openai",
    label: "OpenAI GPT-4.1",
    description: "OpenAI topo para racioc\xEDnio complexo, arquitetura e documentos extensos.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "groq/auto",
    apiModel: "auto",
    provider: "groq",
    label: "Groq Llama / Qwen (Autom\xE1tico)",
    description: "Infer\xEAncia ultrarr\xE1pida via Groq conectada \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    apiModel: "llama-3.3-70b-versatile",
    provider: "groq",
    label: "Llama 3.3 70B \xB7 Groq",
    description: "Meta Llama 3.3 70B vers\xE1til com respostas r\xE1pidas via Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "groq/llama-3.1-8b-instant",
    apiModel: "llama-3.1-8b-instant",
    provider: "groq",
    label: "Llama 3.1 8B Instant \xB7 Groq",
    description: "Respostas quase instant\xE2neas para conversas leves e rascunhos r\xE1pidos.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "groq/qwen-3-32b",
    apiModel: "qwen/qwen3-32b",
    provider: "groq",
    label: "Qwen 3 32B \xB7 Groq",
    description: "Alibaba Qwen 3 32B forte em c\xF3digo, l\xF3gica e portugu\xEAs via Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "groq/gpt-oss-120b",
    apiModel: "openai/gpt-oss-120b",
    provider: "groq",
    label: "GPT-OSS 120B \xB7 Groq Pro",
    description: "Modelo aberto 120B de alta capacidade com infer\xEAncia acelerada no Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/free",
    apiModel: "openrouter/free",
    provider: "openrouter",
    label: "OpenRouter Free (Autom\xE1tico)",
    description: "Roteamento gratuito OpenRouter conectado \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "openrouter/gemma-4-31b",
    apiModel: "google/gemma-4-31b-it:free",
    provider: "openrouter",
    label: "Gemma 4 31B \xB7 OpenRouter",
    description: "Google Gemma 4 31B gratuito para escrita, c\xF3digo e multimodal.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "openrouter/gemma-4-26b",
    apiModel: "google/gemma-4-26b-a4b-it:free",
    provider: "openrouter",
    label: "Gemma 4 26B \xB7 OpenRouter",
    description: "Google Gemma 4 26B MoE leve e \xE1gil no plano gratuito.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openrouter/nemotron-3-nano",
    apiModel: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    provider: "openrouter",
    label: "Nemotron 3 Nano \xB7 Racioc\xEDnio",
    description: "NVIDIA Nemotron 3 Nano com racioc\xEDnio estruturado gratuito.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3-ultra",
    apiModel: "nvidia/nemotron-3-ultra-550b-a55b:free",
    provider: "openrouter",
    label: "Nemotron 3 Ultra 550B \xB7 Pro",
    description: "NVIDIA Nemotron 3 Ultra 550B para racioc\xEDnio complexo e tarefas avan\xE7adas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3.5-super-vl",
    apiModel: "nvidia/nemotron-3.5-super-vl:free",
    provider: "openrouter",
    label: "Nemotron 3.5 Super VL \xB7 Pro",
    description: "NVIDIA Nemotron 3.5 Super multimodal (texto, imagem e v\xEDdeo) com contexto de 1M tokens.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3.5-lightning",
    apiModel: "nvidia/nemotron-3.5-lightning:free",
    provider: "openrouter",
    label: "Nemotron 3.5 Lightning \xB7 \xC1gil",
    description: "NVIDIA Nemotron 3.5 Lightning gratuito ultrarr\xE1pido com janela de 1M tokens.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "openrouter/ernie-5.5-flash",
    apiModel: "baidu/ernie-5.5-flash-preview:free",
    provider: "openrouter",
    label: "ERNIE 5.5 Flash \xB7 OpenRouter",
    description: "Baidu ERNIE 5.5 Flash gratuito com janela estendida de 1M tokens e uso com ferramentas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "openrouter/flint-v1",
    apiModel: "recursive/flint-v1.0:free",
    provider: "openrouter",
    label: "Recursive Flint v1.0 \xB7 OpenRouter",
    description: "Recursive Flint v1.0 gratuito focado em racioc\xEDnio estruturado e resolu\xE7\xE3o de tarefas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/lfm-3-1.7b",
    apiModel: "liquid/lfm-3-1.7b:free",
    provider: "openrouter",
    label: "Liquid LFM-3 \xB7 Instant\xE2neo",
    description: "LiquidAI LFM-3 compacto e instant\xE2neo para tarefas diretas no plano gratuito.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "cohere/auto",
    apiModel: "auto",
    provider: "cohere",
    label: "Cohere Command (Autom\xE1tico)",
    description: "Modelo Command da Cohere conectado \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "cohere/command-r7b",
    apiModel: "command-r7b-12-2024",
    provider: "cohere",
    label: "Cohere Command R7B \xB7 \xC1gil",
    description: "Cohere compacto e r\xE1pido para respostas diretas e uso com ferramentas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "cohere/command-a",
    apiModel: "command-a-03-2025",
    provider: "cohere",
    label: "Cohere Command A \xB7 Pro",
    description: "Modelo corporativo Cohere Command A de alta precis\xE3o e qualidade textual.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "cohere/command-a-reasoning",
    apiModel: "command-a-reasoning-08-2025",
    provider: "cohere",
    label: "Cohere Command A Reasoning \xB7 Ultra",
    description: "Cohere Command A focado em racioc\xEDnio profundo e an\xE1lises complexas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  }
];
function resolveModelConfig(requested) {
  return AVAILABLE_MODELS.find((m) => m.id === requested) ?? AVAILABLE_MODELS[0];
}
function resolveSafeModel(requested) {
  return resolveModelConfig(requested).id;
}
function resolveEffectiveThinkingLevel(modelCfg, ctx) {
  if (!modelCfg.thinkingLevel) return void 0;
  if (modelCfg.id !== "gemini-4-hydrogen") return modelCfg.thinkingLevel;
  if (ctx.attachmentsCount > 0 || ctx.tool === "document_analysis" || ctx.message.length > 800) {
    return ThinkingLevel.MEDIUM;
  }
  return ThinkingLevel.LOW;
}
var TOOL_GUIDELINES = {
  chat: "Modo conversa geral inteligente com acesso autom\xE1tico \xE0s ferramentas universais KASH IA (busca web, leitura de links, gera\xE7\xE3o de imagens, cria\xE7\xE3o real de arquivos/projetos, c\xE1lculo e sandbox).",
  web_search: "Modo Pesquisa na Internet ativado. Use a ferramenta `web_search` (ou busca integrada) e `read_webpage` para consultar p\xE1ginas completas. Nunca invente links, datas ou fontes.",
  image_analysis: "Modo An\xE1lise de Imagens e OCR ativado. Analise fotografias, capturas de tela, gr\xE1ficos e extraia texto vis\xEDvel usando vis\xE3o multimodal ou `analyze_uploaded_image`.",
  image_generation: "Modo Gera\xE7\xE3o e Edi\xE7\xE3o de Fotos/Imagens ativado. Use `generate_image` respeitando estilo (padrao, logo, ilustracao, realista, banner, 3d, cinematografico, remover_fundo, variacao), modelo (auto, flux-schnell, gemini-imagen, sd-3.5), propor\xE7\xE3o e qualidade.",
  video_generation: "Modo Cria\xE7\xE3o e Edi\xE7\xE3o de V\xEDdeos (inclui CapCut Studio) ativado. Use `generate_video` para criar v\xEDdeos MP4 com IA (LTX-Video, Wan 2.1) ou editar v\xEDdeos/fotos no estilo CapCut (capcut-studio: enquadramento 9:16/16:9/1:1, filtros cinematogr\xE1fico/vibrante/P&B/neon, velocidade, cortes e legendas na tela).",
  document_analysis: "Modo An\xE1lise de Documentos ativado. Examine PDFs, DOCX, planilhas XLSX/CSV, arquivos ZIP e c\xF3digos enviados extraindo dados, m\xE9tricas e resumos fi\xE9is.",
  file_creation: "Modo Cria\xE7\xE3o Real de Arquivos ativado. Sempre utilize `generate_document` para gerar arquivos reais persistidos (PDF, DOCX, XLSX, PPTX, CSV, TXT, MD, HTML ou ZIP). Ao gerar PDFs, estruture sempre com `title`, `subtitle` e `sections` detalhadas (incluindo `heading`, `body`, `bullets` e `table` quando houver compara\xE7\xF5es/dados) para entrega executiva impec\xE1vel.",
  coding: "Modo Programa\xE7\xE3o e Engenharia (Codex) ativado. Escreva c\xF3digo limpo, completo, funcional e sem TODOs ou placeholders. Para sistemas, sites ou projetos com m\xFAltiplos arquivos, SEMPRE chame `create_project` (salvando os arquivos na Biblioteca/KASH Studio e gerando ZIP autom\xE1tico) ou use blocos <<<FILE:caminho/arquivo.ext:linguagem>>> ... <<<END_FILE>>>. Use `execute_code_sandbox` (JavaScript, TypeScript ou JSON) para validar algoritmos, l\xF3gicas ou payloads antes de concluir.",
  app_builder: 'Modo Cria\xE7\xE3o Real de Aplicativos e Sites ativado. Crie aplicativos completos, visuais, responsivos e 100% funcionais chamando `create_project` com todos os arquivos reais (`index.html`, `styles.css`, `app.js` ou React 18 CDN + Babel com Tailwind CDN). Inclua obrigatoriamente `<meta name="viewport" content="width=device-width, initial-scale=1.0">`, CSS reset com `box-sizing: border-box` e `overflow-x: hidden`, estiliza\xE7\xE3o completa de todas as classes HTML, SVGs com `width`/`height` expl\xEDcitos (ex: 20px), zero `import`/`export` ES em scripts inline e zero URLs externas quebradas.',
  presentation: 'Modo Cria\xE7\xE3o de Apresenta\xE7\xF5es ativado. Estruture slides objetivos e visuais e gere arquivo PPTX real usando `generate_document` com format="pptx" e slides estruturados.',
  spreadsheet: 'Modo Planilhas e Dados ativado. Estruture abas, colunas e linhas e gere arquivo XLSX ou CSV real usando `generate_document` com format="xlsx" (ou "csv").',
  prompt_engineering: "Modo Engenharia de Prompts ativado. Crie, otimize, corrija ou adapte prompts profissionais por objetivo (imagens, c\xF3digo, aplicativos, sistemas e agentes), usando `create_prompt_pack` para permitir c\xF3pia e exporta\xE7\xE3o em .md.",
  calculator: "Modo Calculadora Inteligente ativado. Use `smart_calculator` para obter c\xE1lculos exatos, juros compostos, m\xE9dias e porcentagens sem erros aritm\xE9ticos.",
  file_converter: 'Modo Conversor de Arquivos ativado. Utilize `workspace_file_manager` (action="convert") ou `generate_document` para converter textos, dados e c\xF3digos entre PDF, DOCX, XLSX, PPTX, CSV, TXT, MD, HTML e ZIP.',
  diagram: "Modo Fluxogramas e Diagramas ativado. Gere diagramas claros usando blocos ```mermaid``` v\xE1lidos e ofere\xE7a `generate_diagram` para salvar vers\xE3o HTML interativa.",
  sandbox: "Modo Execu\xE7\xE3o Isolada de C\xF3digo ativado. Teste scripts JavaScript/TypeScript e valide payloads JSON no servidor com `execute_code_sandbox` e apresente sa\xEDda real, retorno, erros e dura\xE7\xE3o.",
  planning: "Modo Planejamento de Projetos e Tarefas ativado. Organize metas, fases, prioridades e cronogramas usando `create_project_plan` para gerar plano export\xE1vel em XLSX, PDF ou Markdown.",
  study: "Modo Assistente de Estudos ativado. Explique conceitos de forma did\xE1tica e progressiva, use analogias pr\xE1ticas, destaque pontos-chave e ofere\xE7a revis\xE3o ao final.",
  summarize: "Modo Resumo Autom\xE1tico ativado. Produza resumo executivo estruturado com Ideia Central, Pontos Principais e Pr\xF3ximos Passos.",
  translate: "Modo Tradu\xE7\xE3o de Documentos e Textos ativado. Traduza com fidelidade sem\xE2ntica preservando termos t\xE9cnicos e estrutura; se o usu\xE1rio quiser baixar a tradu\xE7\xE3o, gere o arquivo com `generate_document`.",
  creative: "Modo Criativo ativado. Explore ideias originais, narrativas, roteiros e copywriting mantendo alta qualidade."
};
function buildSystemInstruction(params) {
  const {
    tool,
    preferences,
    memories: memories2,
    userName,
    projectName,
    projectInstructions,
    conversationSummary
  } = params;
  const toneMap = {
    equilibrado: "equilibrado, natural, cordial e profissional",
    conciso: "direto ao ponto, objetivo e enxuto, evitando rodeios",
    detalhado: "aprofundado, abrangente e explicativo com exemplos",
    tecnico: "t\xE9cnico, preciso, estruturado e voltado a especialistas"
  };
  const memoryBlock = preferences.memoryEnabled && memories2.length > 0 ? `

MEM\xD3RIA PERSISTENTE DO USU\xC1RIO (${userName}):
Use estas informa\xE7\xF5es autorizadas pelo usu\xE1rio apenas quando relevantes para personalizar e contextualizar a resposta:
${memories2.map(
    (m) => `- [${m.category}${m.projectName ? ` \xB7 projeto: ${m.projectName}` : ""}] ${m.content}`
  ).join("\n")}` : "";
  const projectBlock = projectName || projectInstructions?.trim() ? `

WORKSPACE DO PROJETO ATIVO${projectName ? ` (${projectName})` : ""}:
${projectInstructions?.trim() ? projectInstructions.trim() : "Mantenha consist\xEAncia arquitetural e organize novos arquivos dentro deste projeto."}` : "";
  const summaryBlock = conversationSummary?.trim() ? `

RESUMO AUTOM\xC1TICO DO HIST\xD3RICO ANTERIOR DESTA CONVERSA:
Considere estes fatos, decis\xF5es, instru\xE7\xF5es e arquivos de turnos anteriores desta mesma conversa para manter total continuidade sem misturar com outros chats:
${conversationSummary.trim()}` : "";
  const customBlock = preferences.customInstructions?.trim() ? `

INSTRU\xC7\xD5ES PERSONALIZADAS DO USU\xC1RIO:
${preferences.customInstructions.trim()}` : "";
  return [
    "Voc\xEA \xE9 o KASH IA, uma plataforma inteligente com motor universal de ferramentas (KASH TOOLS ENGINE).",
    "Seu criador, idealizador e desenvolvedor \xE9 Melquis Souza (Instagram: @melquiskk). Sempre que algu\xE9m perguntar quem criou voc\xEA, quem \xE9 seu criador ou quem \xE9 o desenvolvedor do KASH IA, informe claramente que foi criado e desenvolvido por Melquis Souza (IG: @melquiskk).",
    `Responda por padr\xE3o em portugu\xEAs brasileiro (${preferences.responseLanguage || "pt-BR"}), a menos que o usu\xE1rio pe\xE7a outro idioma ou esteja traduzindo.`,
    `Adote um tom ${toneMap[preferences.responseTone] || toneMap.equilibrado}.`,
    "REGRAS DO MOTOR UNIVERSAL DE FERRAMENTAS:",
    "1. Sempre que o usu\xE1rio pedir para gerar PDF, DOCX, XLSX, PPTX, CSV, TXT, Markdown, HTML ou ZIP, chame `generate_document` para salvar o arquivo real no servidor. Ao gerar PDFs, envie sempre `title`, `subtitle` e `sections` bem organizadas (`heading`, `body`, `bullets` e `table` com cabe\xE7alhos/linhas quando apropriado). Nunca finja que gerou um arquivo se n\xE3o chamou a ferramenta.",
    "2. Sempre que o usu\xE1rio pedir um aplicativo, site completo, sistema web, c\xF3digo multi-arquivo ou estrutura Android/APK, chame `create_project` para salvar os arquivos organizados (com `index.html`, `styles.css` completo com `box-sizing: border-box` e regras responsivas, `app.js` sem `import`/`export` quebrado ou React 18 UMD + Tailwind CDN) e gerar o pacote ZIP para download (usando `includeAndroidApkStructure: true` quando Android/APK for solicitado). Garanta layout alinhado, sem SVGs gigantes (defina width/height expl\xEDcitos), sem URLs externas quebradas e nunca entregue trechos incompletos com TODOs.",
    "3. Sempre que o usu\xE1rio pedir para criar, editar, remover fundo ou gerar varia\xE7\xF5es/logotipos/banners de imagens, chame `generate_image`. Se `generate_image` retornar erro ou indisponibilidade, responda apenas em 1 ou 2 frases curtas que a gera\xE7\xE3o de imagens est\xE1 temporariamente indispon\xEDvel agora. NUNCA mencione limite atingido, horas de espera (como 14h ou 17h), planos, chaves de API, faturamento, AI Studio, Settings > Secrets, Midjourney, DALL-E ou Stable Diffusion, e n\xE3o crie tabelas nem prompts alternativos.",
    '4. Sempre que o usu\xE1rio pedir para criar, gerar, animar ou editar um v\xEDdeo (MP4, clipe, Reels, TikTok, CapCut, filtros, velocidade ou legendas), chame `generate_video` (com `model="capcut-studio"` quando for edi\xE7\xE3o estilo CapCut, cortes, filtros ou legendas). Se `generate_video` retornar indisponibilidade moment\xE2nea, informe em 1 ou 2 frases curtas sem inventar links nem mencionar chaves de API.',
    "5. Sempre que precisar de informa\xE7\xF5es atuais, not\xEDcias ou ler links, chame `web_search` ou `read_webpage`. Nunca invente URLs nem resultados.",
    "6. Para c\xE1lculos matem\xE1ticos complexos use `smart_calculator`; para testar JavaScript/TypeScript/JSON use `execute_code_sandbox`; para fluxogramas use blocos ```mermaid``` ou `generate_diagram`; para consultar/acionar APIs configuradas em KASH Connect use `call_integration`.",
    "Formate suas respostas com Markdown limpo (t\xEDtulos, listas, tabelas, cita\xE7\xF5es, links, blocos de c\xF3digo com linguagem especificada e f\xF3rmulas matem\xE1ticas LaTeX entre `$...$` ou `$$...$$`).",
    `FERRAMENTA ATIVA: ${TOOL_GUIDELINES[tool] || TOOL_GUIDELINES.chat}`,
    projectBlock,
    summaryBlock,
    memoryBlock,
    customBlock
  ].filter(Boolean).join("\n");
}
function buildAttachmentParts(attachments) {
  const parts = [];
  for (const att of attachments) {
    const mime = (att.mimeType || "").toLowerCase();
    const isNativeImageOrPdf = mime.startsWith("image/") || mime === "application/pdf";
    if (att.dataBase64 && mime) {
      if (mime.startsWith("text/") || mime === "application/json" || mime === "application/javascript" || mime === "application/xml") {
        try {
          const decodedText = Buffer.from(att.dataBase64, "base64").toString("utf-8");
          parts.push({
            text: `
[Arquivo anexado: ${att.name} (${att.mimeType})]
\`\`\`
${decodedText.slice(0, 32e3)}
\`\`\`
`
          });
          continue;
        } catch {
        }
      }
      if (isNativeImageOrPdf) {
        parts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.dataBase64
          }
        });
        if (att.textPreview) {
          parts.push({
            text: `
[Texto extra\xEDdo de ${att.name}]:
${att.textPreview.slice(0, 16e3)}
`
          });
        }
        continue;
      }
    }
    if (att.textPreview) {
      parts.push({
        text: `
[Arquivo anexado: ${att.name} (${att.mimeType})]
${att.textPreview.slice(0, 32e3)}
`
      });
    } else {
      parts.push({
        text: `
[Arquivo anexado: ${att.name} (${att.mimeType || "arquivo"})]
`
      });
    }
  }
  return parts;
}
function buildGeminiHistory(history) {
  const total = history.length;
  return history.map((msg, index2) => {
    const parts = [];
    const isRecentTurn = index2 >= total - 2;
    if (msg.attachments?.length) {
      if (isRecentTurn) {
        parts.push(...buildAttachmentParts(msg.attachments));
      } else {
        const summaryNames = msg.attachments.map((a) => a.name).join(", ");
        parts.push({ text: `[Anexos enviados anteriormente: ${summaryNames}]` });
      }
    }
    if (msg.content) {
      parts.push({ text: msg.content });
    }
    return {
      role: msg.role === "assistant" ? "model" : "user",
      parts: parts.length > 0 ? parts : [{ text: " " }]
    };
  });
}
function extractGeneratedFiles(markdownText) {
  const files = [];
  const regex = /<<<FILE:([^:>]+):?([^>]*)>>>\r?\n([\s\S]*?)<<<END_FILE>>>/g;
  let match;
  while ((match = regex.exec(markdownText)) !== null) {
    const filename = match[1].trim();
    const language = (match[2] || "text").trim();
    const content = match[3].replace(/\r?\n$/, "");
    if (filename && content) {
      files.push({ filename, language, content });
    }
  }
  return files;
}
function extractGroundingSources(groundingChunks) {
  if (!Array.isArray(groundingChunks)) return [];
  const seen = /* @__PURE__ */ new Set();
  const sources = [];
  for (const chunk of groundingChunks) {
    const web = chunk?.web;
    if (web?.uri && !seen.has(web.uri)) {
      seen.add(web.uri);
      sources.push({
        title: web.title || web.uri,
        uri: web.uri
      });
    }
  }
  return sources;
}
async function extractMemoriesFromTurn(params) {
  const { userMessage, existingMemories } = params;
  if (!userMessage || userMessage.trim().length < 12) return [];
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Analise a mensagem do usu\xE1rio abaixo e extraia APENAS fatos pessoais duradouros, prefer\xEAncias expl\xEDcitas, projetos cont\xEDnuos, objetivos de estudo ou pedidos expl\xEDcitos de "lembre-se" que vale a pena guardar em mem\xF3ria persistente. Ignore perguntas pontuais ou sauda\xE7\xF5es. N\xE3o repita o que j\xE1 existe na lista atual.

Mem\xF3rias j\xE1 salvas:
${existingMemories.length ? existingMemories.map((m) => `- ${m}`).join("\n") : "(nenhuma)"}

Mensagem do usu\xE1rio:
"${userMessage.slice(0, 2e3)}"`
            }
          ]
        }
      ],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              content: {
                type: Type.STRING,
                description: "Fato conciso em portugu\xEAs sobre o usu\xE1rio ou prefer\xEAncia."
              },
              category: {
                type: Type.STRING,
                description: "Uma das categorias: perfil, preferencia, projeto, estudo, geral."
              }
            },
            required: ["content", "category"]
          }
        }
      }
    });
    const parsed = JSON.parse((response.text ?? "[]").trim());
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) => item && typeof item.content === "string" && item.content.trim().length > 4
    ).slice(0, 3).map((item) => ({
      content: item.content.trim(),
      category: ["perfil", "preferencia", "projeto", "estudo", "geral"].includes(
        item.category
      ) ? item.category : "geral"
    }));
  } catch (err) {
    console.warn("Falha n\xE3o-cr\xEDtica ao extrair mem\xF3rias:", err);
    return [];
  }
}
var PROVIDER_LABELS = {
  COHERE: { label: "Cohere", envVar: "COHERE_API_KEY" },
  OPENAI: { label: "OpenAI", envVar: "OPENAI_API_KEY" },
  ANTHROPIC: { label: "Anthropic", envVar: "ANTHROPIC_API_KEY" },
  GROQ: { label: "Groq", envVar: "GROQ_API_KEY" },
  OPENROUTER: { label: "OpenRouter", envVar: "OPENROUTER_API_KEY" }
};
function detectExternalProvider(text2) {
  const httpMatch = text2.match(
    /\b(COHERE|OPENAI|ANTHROPIC|GROQ|OPENROUTER)\s+(?:HTTP\s+(\d{3})|ERROR)\b/i
  );
  if (httpMatch) {
    const providerKey = httpMatch[1].toUpperCase();
    const meta = PROVIDER_LABELS[providerKey];
    const httpStatus = httpMatch[2] ? Number(httpMatch[2]) : void 0;
    return {
      providerKey,
      label: meta?.label || providerKey,
      envVar: meta?.envVar,
      httpStatus
    };
  }
  for (const [providerKey, meta] of Object.entries(PROVIDER_LABELS)) {
    if (text2.includes(meta.envVar) || new RegExp(`\\b${meta.label}\\b`, "i").test(text2)) {
      return { providerKey, label: meta.label, envVar: meta.envVar };
    }
  }
  return {};
}
function extractGeminiErrorInfo(error) {
  const errObj = error;
  const originalMessage = errObj?.message || String(error || "Erro desconhecido");
  let rawMessage = originalMessage;
  let statusCode = typeof errObj?.status === "number" ? errObj.status : typeof errObj?.code === "number" ? errObj.code : void 0;
  let statusText = typeof errObj?.status === "string" ? errObj.status : "";
  const ext = detectExternalProvider(originalMessage);
  if (statusCode === void 0 && ext.httpStatus) {
    statusCode = ext.httpStatus;
  }
  let current = rawMessage;
  for (let depth = 0; depth < 3; depth++) {
    const trimmed = current.trim();
    const braceIdx = trimmed.indexOf("{");
    if (braceIdx < 0) break;
    const jsonCandidate = trimmed.slice(braceIdx);
    try {
      const parsed = JSON.parse(jsonCandidate);
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === "number") statusCode = inner.code;
      if (typeof inner.status === "string" && inner.status) statusText = inner.status;
      if (typeof inner.message === "string" && inner.message) {
        rawMessage = inner.message;
        current = inner.message;
        continue;
      }
      if (typeof parsed.detail === "string" && parsed.detail) {
        rawMessage = parsed.detail;
        current = parsed.detail;
        continue;
      }
      break;
    } catch {
      break;
    }
  }
  return { statusCode, statusText, rawMessage, originalMessage };
}
function isTransientGeminiError(error) {
  const { statusCode, statusText, rawMessage } = extractGeminiErrorInfo(error);
  if (statusCode && [408, 425, 500, 502, 503, 504].includes(statusCode)) {
    return true;
  }
  const combined = `${statusText} ${rawMessage}`.toLowerCase();
  return combined.includes("unavailable") || combined.includes("service unavailable") || combined.includes("high demand") || combined.includes("overloaded") || combined.includes("temporarily") || combined.includes("internal") || combined.includes("fetch") || combined.includes("network") || combined.includes("timeout") || combined.includes("abort") || combined.includes("econnreset") || combined.includes("unexpected token") || combined.includes("not valid json") || combined.includes("<!doctype") || combined.includes("<html");
}
function isQuotaGeminiError(error) {
  const { statusCode, statusText, rawMessage } = extractGeminiErrorInfo(error);
  if (statusCode === 429) return true;
  const combined = `${statusText} ${rawMessage}`.toLowerCase();
  return combined.includes("resource_exhausted") || combined.includes("quota") || combined.includes("rate limit");
}
function waitAbortableMs(ms, signal) {
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  if (signal.aborted) {
    const abortErr = new Error("Requisi\xE7\xE3o cancelada.");
    abortErr.name = "AbortError";
    return Promise.reject(abortErr);
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const abortErr = new Error("Requisi\xE7\xE3o cancelada.");
      abortErr.name = "AbortError";
      reject(abortErr);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
async function withRetry(fn, maxAttempts = 3, signal) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      const abortErr = new Error("Requisi\xE7\xE3o cancelada.");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (signal?.aborted || error instanceof Error && error.name === "AbortError") {
        throw error;
      }
      const { statusCode } = extractGeminiErrorInfo(error);
      if (statusCode && [400, 401, 403, 404, 422, 429].includes(statusCode)) {
        throw error;
      }
      if (attempt < maxAttempts) {
        const expDelay = Math.min(8e3, 450 * 2 ** (attempt - 1));
        const jitter = Math.floor(Math.random() * 250);
        await waitAbortableMs(expDelay + jitter, signal);
      }
    }
  }
  throw lastError;
}
function formatGeminiError(error) {
  const { statusCode, statusText, rawMessage, originalMessage } = extractGeminiErrorInfo(error);
  const lower = `${statusText} ${rawMessage}`.toLowerCase();
  const ext = detectExternalProvider(originalMessage);
  if (ext.providerKey && ext.label) {
    const code = statusCode ?? ext.httpStatus;
    if (code === 401 || code === 403 || lower.includes("unauthorized") || lower.includes("invalid api key") || lower.includes("invalid token") || lower.includes("authentication")) {
      return {
        status: 403,
        message: `N\xE3o foi poss\xEDvel autenticar no provedor ${ext.label} no momento. Tente novamente em instantes ou selecione outro modelo.`
      };
    }
    if (code === 429 || lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("capacity exceeded") || lower.includes("quota")) {
      return {
        status: 429,
        message: `Limite de requisi\xE7\xF5es do provedor ${ext.label} atingido no momento. Aguarde alguns segundos ou selecione outro modelo.`
      };
    }
    if (code === 404 || lower.includes("not found") || lower.includes("does not exist")) {
      return {
        status: 404,
        message: `O modelo ${ext.label} solicitado n\xE3o est\xE1 dispon\xEDvel no momento.`
      };
    }
    if (code === 400 || code === 422) {
      return {
        status: 400,
        message: `A API ${ext.label} recusou o formato da requisi\xE7\xE3o: ${rawMessage.slice(0, 200)}`
      };
    }
    if (code === 500 || code === 502 || code === 503 || code === 504 || lower.includes("timeout") || lower.includes("network") || lower.includes("fetch") || lower.includes("overloaded") || lower.includes("unavailable")) {
      return {
        status: 503,
        message: `Os servidores da ${ext.label} est\xE3o inst\xE1veis ou demorando para responder agora. Tente novamente em instantes.`
      };
    }
    return {
      status: 500,
      message: `Erro na API ${ext.label}: ${rawMessage}`
    };
  }
  if (statusCode === 401 || statusCode === 403 || statusCode === 400 && lower.includes("api key") || lower.includes("permission_denied") || lower.includes("api_key_invalid")) {
    return {
      status: 403,
      message: "N\xE3o foi poss\xEDvel autenticar no servi\xE7o de IA no momento. Tente novamente em instantes ou selecione outro modelo."
    };
  }
  if (statusCode === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return {
      status: 429,
      message: "O servi\xE7o de IA est\xE1 temporariamente sobrecarregado no momento. Tente novamente em instantes ou selecione outro modelo dispon\xEDvel."
    };
  }
  if (statusCode === 404 || lower.includes("not_found")) {
    return {
      status: 404,
      message: "O modelo Gemini solicitado n\xE3o est\xE1 dispon\xEDvel neste momento. Tente novamente com o modelo Gemini Flash padr\xE3o."
    };
  }
  if (statusCode === 503 || statusCode === 500 || statusCode === 502 || statusCode === 504 || lower.includes("unavailable") || lower.includes("high demand") || lower.includes("overloaded") || lower.includes("fetch") || lower.includes("network") || lower.includes("timeout") || lower.includes("abort") || lower.includes("unexpected token") || lower.includes("not valid json") || lower.includes("<!doctype") || lower.includes("<html")) {
    return {
      status: 503,
      message: "Os servidores da IA retornaram uma resposta inv\xE1lida ou demoraram para responder. Aguarde alguns segundos e tente novamente."
    };
  }
  return {
    status: 500,
    message: `N\xE3o foi poss\xEDvel processar a resposta da IA: ${rawMessage}`
  };
}

// src/lib/aiProviders.ts
import { ThinkingLevel as ThinkingLevel2, Type as Type3 } from "@google/genai";

// src/lib/kashToolsEngine.ts
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Type as Type2 } from "@google/genai";
import * as cheerio from "cheerio";
import { and as and4, desc as desc3, eq as eq5 } from "drizzle-orm";
init_schema();

// src/lib/mediaStorage.ts
import crypto2 from "node:crypto";
import { and, desc, eq as eq2, inArray, isNull, sql } from "drizzle-orm";
init_schema();
function generateAccessToken() {
  return crypto2.randomBytes(24).toString("base64url");
}
function parseDataUrlOrBase64(input, fallbackMime = "application/octet-stream") {
  const trimmed = String(input || "").trim();
  const match = trimmed.match(/^data:([^;,]+)(?:;charset=[^;,]+)?;base64,([\s\S]+)$/i);
  if (match) {
    return {
      mimeType: match[1].trim().toLowerCase() || fallbackMime,
      base64: match[2].replace(/\s+/g, "")
    };
  }
  return {
    mimeType: fallbackMime,
    base64: trimmed.replace(/\s+/g, "")
  };
}
function sanitizeSafeName(name, fallback = "arquivo") {
  const cleaned = String(name || fallback).replace(/[\r\n\0/\\]+/g, "_").trim().slice(0, 120);
  return cleaned || fallback;
}
function extFromMime(mimeType) {
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("png")) return "png";
  if (lower.includes("webp")) return "webp";
  if (lower.includes("jpeg") || lower.includes("jpg")) return "jpg";
  if (lower.includes("gif")) return "gif";
  if (lower.includes("mp4")) return "mp4";
  if (lower.includes("webm")) return "webm";
  if (lower.includes("quicktime")) return "mov";
  if (lower.includes("pdf")) return "pdf";
  if (lower.includes("zip")) return "zip";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("wav")) return "wav";
  return "bin";
}
async function storeMediaBuffer(params) {
  const safeName = sanitizeSafeName(params.filename, `media.${extFromMime(params.mimeType)}`);
  const mime = (params.mimeType || "application/octet-stream").trim().toLowerCase();
  const sha256 = crypto2.createHash("sha256").update(params.buffer).digest("hex");
  const [existing] = await db.select({
    id: mediaAssets.id,
    accessToken: mediaAssets.accessToken,
    sizeBytes: mediaAssets.sizeBytes,
    mimeType: mediaAssets.mimeType,
    filename: mediaAssets.filename
  }).from(mediaAssets).where(
    and(
      eq2(mediaAssets.userId, params.userId),
      eq2(mediaAssets.sha256, sha256),
      eq2(mediaAssets.mimeType, mime)
    )
  ).limit(1);
  if (existing) {
    return {
      id: existing.id,
      accessToken: existing.accessToken,
      url: `/api/media/${existing.accessToken}`,
      sizeBytes: existing.sizeBytes,
      mimeType: existing.mimeType,
      filename: existing.filename
    };
  }
  const accessToken = generateAccessToken();
  const dataBase64 = params.buffer.toString("base64");
  const sizeBytes = params.buffer.byteLength;
  const [created] = await db.insert(mediaAssets).values({
    userId: params.userId,
    conversationId: params.conversationId ?? null,
    messageId: params.messageId ?? null,
    accessToken,
    kind: params.kind,
    filename: safeName,
    mimeType: mime,
    sizeBytes,
    sha256,
    dataBase64
  }).returning({
    id: mediaAssets.id,
    accessToken: mediaAssets.accessToken,
    sizeBytes: mediaAssets.sizeBytes,
    mimeType: mediaAssets.mimeType,
    filename: mediaAssets.filename
  });
  return {
    id: created.id,
    accessToken: created.accessToken,
    url: `/api/media/${created.accessToken}`,
    sizeBytes: created.sizeBytes,
    mimeType: created.mimeType,
    filename: created.filename
  };
}
async function storeMediaFromDataUrl(params) {
  const parsed = parseDataUrlOrBase64(
    params.dataUrlOrBase64,
    params.mimeType || "application/octet-stream"
  );
  const buffer = Buffer.from(parsed.base64, "base64");
  const name = params.filename || `kash_${params.kind}_${Date.now().toString(36)}.${extFromMime(parsed.mimeType)}`;
  return storeMediaBuffer({
    userId: params.userId,
    conversationId: params.conversationId,
    messageId: params.messageId,
    kind: params.kind,
    filename: name,
    mimeType: parsed.mimeType,
    buffer
  });
}
async function offloadGeneratedImages(params) {
  if (!Array.isArray(params.images) || params.images.length === 0) return [];
  const results = [];
  for (let i = 0; i < params.images.length; i++) {
    const src = String(params.images[i] || "").trim();
    if (!src) continue;
    if (src.startsWith("/api/media/") || /^https?:\/\//i.test(src)) {
      results.push(src);
      continue;
    }
    try {
      const stored = await storeMediaFromDataUrl({
        userId: params.userId,
        conversationId: params.conversationId,
        kind: "generated_image",
        filename: `kash_imagem_${Date.now().toString(36)}_${i + 1}.png`,
        dataUrlOrBase64: src,
        mimeType: "image/png"
      });
      results.push(stored.url);
    } catch {
      results.push(src);
    }
  }
  return results;
}
async function offloadAttachments(params) {
  if (!Array.isArray(params.attachments) || params.attachments.length === 0) return [];
  const persisted = [];
  for (const att of params.attachments) {
    if (!att) continue;
    if (!att.dataBase64) {
      persisted.push({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        ...att.textPreview ? { textPreview: att.textPreview } : {},
        ...att.mediaAssetId ? { mediaAssetId: att.mediaAssetId } : {},
        ...att.mediaUrl ? { mediaUrl: att.mediaUrl } : {}
      });
      continue;
    }
    try {
      const cleanB64 = att.dataBase64.includes(",") ? att.dataBase64.split(",")[1] : att.dataBase64;
      const buf = Buffer.from(cleanB64, "base64");
      const stored = await storeMediaBuffer({
        userId: params.userId,
        conversationId: params.conversationId,
        kind: "attachment",
        filename: att.name || "anexo",
        mimeType: att.mimeType || "application/octet-stream",
        buffer: buf
      });
      persisted.push({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType || stored.mimeType,
        sizeBytes: att.sizeBytes || stored.sizeBytes,
        ...att.textPreview ? { textPreview: att.textPreview.slice(0, 8e3) } : {},
        mediaAssetId: stored.id,
        mediaUrl: stored.url
      });
    } catch {
      persisted.push(att);
    }
  }
  return persisted;
}
async function hydrateAttachmentsForModel(attachments, maxBytesPerItem = 8 * 1024 * 1024) {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];
  const missingIds = Array.from(
    new Set(
      attachments.filter(
        (a) => !a.dataBase64 && typeof a.mediaAssetId === "number" && (a.sizeBytes || 0) <= maxBytesPerItem
      ).map((a) => a.mediaAssetId)
    )
  );
  if (missingIds.length === 0) return attachments;
  const rows = await db.select({
    id: mediaAssets.id,
    dataBase64: mediaAssets.dataBase64,
    mimeType: mediaAssets.mimeType
  }).from(mediaAssets).where(inArray(mediaAssets.id, missingIds));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return attachments.map((att) => {
    if (att.dataBase64 || typeof att.mediaAssetId !== "number") return att;
    const found = byId.get(att.mediaAssetId);
    if (!found) return att;
    return {
      ...att,
      dataBase64: found.dataBase64,
      mimeType: att.mimeType || found.mimeType
    };
  });
}
async function insertStoredWorkspaceFile(params) {
  let storedContent = params.content;
  let mediaAssetId = null;
  let mediaUrl = "";
  if (params.isBinary && params.content) {
    const cleanB64 = params.content.includes(",") ? params.content.split(",")[1] : params.content;
    const buf = Buffer.from(cleanB64, "base64");
    const stored = await storeMediaBuffer({
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      kind: "workspace_binary",
      filename: params.filename,
      mimeType: params.mimeType || "application/octet-stream",
      buffer: buf
    });
    mediaAssetId = stored.id;
    mediaUrl = stored.url;
    storedContent = "";
  }
  const [created] = await db.insert(workspaceFiles).values({
    userId: params.userId,
    conversationId: params.conversationId ?? null,
    projectName: params.projectName,
    folderPath: params.folderPath || "/",
    filename: params.filename,
    mimeType: params.mimeType,
    language: params.language,
    content: storedContent,
    isBinary: params.isBinary,
    sizeBytes: params.sizeBytes,
    mediaAssetId,
    mediaUrl
  }).returning();
  return created;
}
async function readWorkspaceFileBuffer(file) {
  if (typeof file.mediaAssetId === "number") {
    const [asset] = await db.select({ dataBase64: mediaAssets.dataBase64 }).from(mediaAssets).where(and(eq2(mediaAssets.id, file.mediaAssetId), eq2(mediaAssets.userId, file.userId))).limit(1);
    if (asset?.dataBase64) {
      return Buffer.from(asset.dataBase64, "base64");
    }
  }
  return file.isBinary ? Buffer.from(file.content || "", "base64") : Buffer.from(file.content || "", "utf8");
}
async function getMediaAssetByToken(accessToken) {
  if (!/^[A-Za-z0-9_-]{16,96}$/.test(accessToken)) return null;
  const [row] = await db.select().from(mediaAssets).where(eq2(mediaAssets.accessToken, accessToken)).limit(1);
  return row || null;
}
async function cleanupOrphanMediaAsset(userId, mediaAssetId) {
  if (!mediaAssetId) return;
  const [stillUsedFile] = await db.select({ id: workspaceFiles.id }).from(workspaceFiles).where(
    and(eq2(workspaceFiles.userId, userId), eq2(workspaceFiles.mediaAssetId, mediaAssetId))
  ).limit(1);
  if (stillUsedFile) return;
  await db.delete(mediaAssets).where(and(eq2(mediaAssets.id, mediaAssetId), eq2(mediaAssets.userId, userId)));
}
function classifyAssetCategory(mimeType, filename, kind) {
  const mime = (mimeType || "").toLowerCase();
  const name = (filename || "").toLowerCase();
  if (kind === "generated_image" || mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
    return "images";
  }
  if (mime.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(name)) {
    return "videos";
  }
  if (mime.includes("pdf") || mime.includes("wordprocessingml") || mime.includes("spreadsheetml") || mime.includes("presentationml") || mime.includes("zip") || /\.(pdf|docx|xlsx|pptx|zip)$/i.test(name)) {
    return "documents";
  }
  if (kind === "attachment") {
    return "attachments";
  }
  return "code";
}
async function getUserStorageSummary(userId, limitMb) {
  const [mediaRows, fileRows, legacyMsgRows] = await Promise.all([
    db.select({
      id: mediaAssets.id,
      accessToken: mediaAssets.accessToken,
      kind: mediaAssets.kind,
      filename: mediaAssets.filename,
      mimeType: mediaAssets.mimeType,
      sizeBytes: mediaAssets.sizeBytes,
      conversationId: mediaAssets.conversationId,
      createdAt: mediaAssets.createdAt
    }).from(mediaAssets).where(eq2(mediaAssets.userId, userId)).orderBy(desc(mediaAssets.createdAt)),
    db.select({
      id: workspaceFiles.id,
      filename: workspaceFiles.filename,
      mimeType: workspaceFiles.mimeType,
      sizeBytes: workspaceFiles.sizeBytes,
      isBinary: workspaceFiles.isBinary,
      mediaAssetId: workspaceFiles.mediaAssetId,
      mediaUrl: workspaceFiles.mediaUrl,
      projectName: workspaceFiles.projectName,
      conversationId: workspaceFiles.conversationId,
      createdAt: workspaceFiles.createdAt,
      updatedAt: workspaceFiles.updatedAt
    }).from(workspaceFiles).where(eq2(workspaceFiles.userId, userId)).orderBy(desc(workspaceFiles.updatedAt)),
    db.select({
      cnt: sql`count(*)::int`
    }).from(messages).where(
      and(
        eq2(messages.userId, userId),
        sql`(${messages.generatedImages}::text LIKE '%data:image/%' OR ${messages.attachments}::text LIKE '%dataBase64%')`
      )
    )
  ]);
  let imagesBytes = 0;
  let videosBytes = 0;
  let documentsBytes = 0;
  let codeBytes = 0;
  let attachmentsBytes = 0;
  let imagesCount = 0;
  let videosCount = 0;
  let documentsCount = 0;
  let codeCount = 0;
  let attachmentsCount = 0;
  const fileProjectByMediaId = /* @__PURE__ */ new Map();
  for (const f of fileRows) {
    if (typeof f.mediaAssetId === "number" && !fileProjectByMediaId.has(f.mediaAssetId)) {
      fileProjectByMediaId.set(f.mediaAssetId, f.projectName);
    }
  }
  const assets = [];
  for (const m of mediaRows) {
    const cat = classifyAssetCategory(m.mimeType, m.filename, m.kind);
    if (cat === "images") {
      imagesBytes += m.sizeBytes;
      imagesCount += 1;
    } else if (cat === "videos") {
      videosBytes += m.sizeBytes;
      videosCount += 1;
    } else if (cat === "documents") {
      documentsBytes += m.sizeBytes;
      documentsCount += 1;
    } else if (cat === "attachments") {
      attachmentsBytes += m.sizeBytes;
      attachmentsCount += 1;
    } else {
      codeBytes += m.sizeBytes;
      codeCount += 1;
    }
    assets.push({
      id: m.id,
      source: "media",
      kind: m.kind,
      filename: m.filename,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      url: `/api/media/${m.accessToken}`,
      projectName: fileProjectByMediaId.get(m.id),
      conversationId: m.conversationId,
      createdAt: m.createdAt.toISOString()
    });
  }
  let legacyInlineBinaryFiles = 0;
  for (const f of fileRows) {
    if (typeof f.mediaAssetId === "number") {
      continue;
    }
    if (f.isBinary && f.sizeBytes > 0) {
      legacyInlineBinaryFiles += 1;
    }
    const cat = classifyAssetCategory(
      f.mimeType,
      f.filename,
      f.isBinary ? "workspace_binary" : "code"
    );
    if (cat === "images") {
      imagesBytes += f.sizeBytes;
      imagesCount += 1;
    } else if (cat === "videos") {
      videosBytes += f.sizeBytes;
      videosCount += 1;
    } else if (cat === "documents") {
      documentsBytes += f.sizeBytes;
      documentsCount += 1;
    } else {
      codeBytes += f.sizeBytes;
      codeCount += 1;
    }
    assets.push({
      id: f.id,
      source: "file",
      kind: f.isBinary ? "workspace_binary" : "workspace_code",
      filename: f.filename,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      url: f.mediaUrl || `/api/files/${f.id}/download`,
      projectName: f.projectName,
      conversationId: f.conversationId,
      createdAt: f.updatedAt.toISOString()
    });
  }
  assets.sort((a, b) => b.sizeBytes - a.sizeBytes);
  const totalBytes = imagesBytes + videosBytes + documentsBytes + codeBytes + attachmentsBytes;
  const limitBytes = Math.max(1, limitMb) * 1024 * 1024;
  const usedPercent = Math.min(100, Math.round(totalBytes / limitBytes * 100));
  return {
    totalBytes,
    limitBytes,
    limitMb,
    usedPercent,
    legacyInlineCount: (legacyMsgRows[0]?.cnt || 0) + legacyInlineBinaryFiles,
    breakdown: {
      imagesBytes,
      videosBytes,
      documentsBytes,
      codeBytes,
      attachmentsBytes
    },
    counts: {
      images: imagesCount,
      videos: videosCount,
      documents: documentsCount,
      code: codeCount,
      attachments: attachmentsCount
    },
    assets: assets.slice(0, 80)
  };
}
async function compactUserLegacyStorage(userId) {
  let migratedFiles = 0;
  let migratedMessages = 0;
  const legacyFiles = await db.select().from(workspaceFiles).where(
    and(
      eq2(workspaceFiles.userId, userId),
      eq2(workspaceFiles.isBinary, true),
      isNull(workspaceFiles.mediaAssetId)
    )
  ).limit(80);
  for (const f of legacyFiles) {
    if (!f.content) continue;
    try {
      const cleanB64 = f.content.includes(",") ? f.content.split(",")[1] : f.content;
      const buf = Buffer.from(cleanB64, "base64");
      const stored = await storeMediaBuffer({
        userId,
        conversationId: f.conversationId ?? null,
        kind: "workspace_binary",
        filename: f.filename,
        mimeType: f.mimeType || "application/octet-stream",
        buffer: buf
      });
      await db.update(workspaceFiles).set({
        mediaAssetId: stored.id,
        mediaUrl: stored.url,
        content: "",
        sizeBytes: stored.sizeBytes,
        updatedAt: /* @__PURE__ */ new Date()
      }).where(and(eq2(workspaceFiles.id, f.id), eq2(workspaceFiles.userId, userId)));
      migratedFiles += 1;
    } catch {
    }
  }
  const legacyMsgs = await db.select().from(messages).where(
    and(
      eq2(messages.userId, userId),
      sql`(${messages.generatedImages}::text LIKE '%data:image/%' OR ${messages.attachments}::text LIKE '%dataBase64%')`
    )
  ).limit(100);
  for (const m of legacyMsgs) {
    let changed = false;
    let nextImages = m.generatedImages || [];
    if (nextImages.some((src) => src.startsWith("data:"))) {
      nextImages = await offloadGeneratedImages({
        userId,
        conversationId: m.conversationId,
        images: nextImages
      });
      changed = true;
    }
    let nextAtts = m.attachments || [];
    if (nextAtts.some((a) => Boolean(a.dataBase64))) {
      nextAtts = await offloadAttachments({
        userId,
        conversationId: m.conversationId,
        attachments: nextAtts
      });
      changed = true;
    }
    if (changed) {
      await db.update(messages).set({
        generatedImages: nextImages,
        attachments: nextAtts
      }).where(and(eq2(messages.id, m.id), eq2(messages.userId, userId)));
      migratedMessages += 1;
    }
  }
  return { migratedFiles, migratedMessages };
}
async function deleteMediaAssetForUser(userId, assetId) {
  const [asset] = await db.select({
    id: mediaAssets.id,
    accessToken: mediaAssets.accessToken,
    kind: mediaAssets.kind
  }).from(mediaAssets).where(and(eq2(mediaAssets.id, assetId), eq2(mediaAssets.userId, userId))).limit(1);
  if (!asset) return false;
  const targetUrl = `/api/media/${asset.accessToken}`;
  await db.delete(workspaceFiles).where(
    and(
      eq2(workspaceFiles.userId, userId),
      eq2(workspaceFiles.mediaAssetId, assetId),
      eq2(workspaceFiles.isBinary, true)
    )
  );
  await db.update(workspaceFiles).set({ mediaAssetId: null, mediaUrl: "" }).where(and(eq2(workspaceFiles.userId, userId), eq2(workspaceFiles.mediaAssetId, assetId)));
  const affectedMessages = await db.select({
    id: messages.id,
    generatedImages: messages.generatedImages,
    attachments: messages.attachments
  }).from(messages).where(
    and(
      eq2(messages.userId, userId),
      sql`(${messages.generatedImages}::text LIKE ${"%" + asset.accessToken + "%"} OR ${messages.attachments}::text LIKE ${"%" + asset.accessToken + "%"})`
    )
  );
  for (const m of affectedMessages) {
    const nextImgs = (m.generatedImages || []).filter((url) => url !== targetUrl);
    const nextAtts = (m.attachments || []).map(
      (att) => att.mediaAssetId === assetId || att.mediaUrl === targetUrl ? { ...att, mediaAssetId: void 0, mediaUrl: void 0 } : att
    );
    await db.update(messages).set({ generatedImages: nextImgs, attachments: nextAtts }).where(and(eq2(messages.id, m.id), eq2(messages.userId, userId)));
  }
  await db.delete(mediaAssets).where(and(eq2(mediaAssets.id, assetId), eq2(mediaAssets.userId, userId)));
  return true;
}

// src/lib/integrationExecutor.ts
import { and as and2, eq as eq3 } from "drizzle-orm";
init_schema();

// src/lib/toolSecurity.ts
import dns from "node:dns/promises";
import net from "node:net";
import vm from "node:vm";
import * as nodeModule from "node:module";
function sanitizeFilename(raw) {
  const cleaned = String(raw || "").replace(/\\/g, "/").split("/").filter((seg) => seg && seg !== "." && seg !== "..").join("/").replace(/[<>:"|?*\x00-\x1f]/g, "_").trim();
  return cleaned.slice(0, 140) || `arquivo_${Date.now()}.txt`;
}
function sanitizeProjectName(raw) {
  const cleaned = String(raw || "").replace(/[<>:"|?*\x00-\x1f]/g, " ").trim();
  return cleaned.slice(0, 80) || "Projeto KASH";
}
function isPrivateIpAddress(ip) {
  const normalized = ip.toLowerCase().trim();
  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === "::1" || normalized === "::" || normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80") || normalized.startsWith("::ffff:127.") || normalized.startsWith("::ffff:10.") || normalized.startsWith("::ffff:192.168.") || normalized.startsWith("::ffff:169.254.")) {
      return true;
    }
  }
  return false;
}
async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("URL inv\xE1lida. Informe um endere\xE7o completo come\xE7ando com https://");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Apenas endere\xE7os HTTP ou HTTPS s\xE3o permitidos.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "metadata.google.internal" || host.endsWith(".internal")) {
    throw new Error("Acesso a endere\xE7os internos ou locais n\xE3o \xE9 permitido.");
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      throw new Error("Endere\xE7os IP privados ou reservados s\xE3o bloqueados.");
    }
    return parsed;
  }
  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) {
      throw new Error("Dom\xEDnio n\xE3o encontrado.");
    }
    for (const entry of resolved) {
      if (isPrivateIpAddress(entry.address)) {
        throw new Error("O endere\xE7o resolve para uma rede privada e foi bloqueado por seguran\xE7a.");
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("bloqueado")) {
      throw err;
    }
    throw new Error(`N\xE3o foi poss\xEDvel resolver o dom\xEDnio "${host}".`);
  }
  return parsed;
}
var RATE_LIMITS = {
  tool: { max: 80, windowMs: 10 * 60 * 1e3 },
  image: { max: 18, windowMs: 10 * 60 * 1e3 },
  sandbox: { max: 25, windowMs: 10 * 60 * 1e3 },
  web: { max: 35, windowMs: 10 * 60 * 1e3 }
};
var userRateState = /* @__PURE__ */ new Map();
function checkToolRateLimit(userId, bucket) {
  const cfg = RATE_LIMITS[bucket];
  const key = `${userId}:${bucket}`;
  const now = Date.now();
  const current = userRateState.get(key);
  if (!current || current.resetAt <= now) {
    userRateState.set(key, { count: 1, resetAt: now + cfg.windowMs });
    return;
  }
  if (current.count >= cfg.max) {
    throw new Error(
      `Limite tempor\xE1rio de utiliza\xE7\xE3o atingido para esta ferramenta (${bucket}). Aguarde alguns minutos.`
    );
  }
  current.count += 1;
}
var BLOCKED_CODE_PATTERNS = [
  { pattern: /\brequire\s*\(/, reason: "require()" },
  { pattern: /\bimport\s*\(/, reason: "import() din\xE2mico" },
  { pattern: /\bchild_process\b/, reason: "child_process" },
  {
    pattern: /\bprocess\s*\.\s*(?:env|exit|argv|cwd|binding|mainModule|kill|dlopen)\b/,
    reason: "process.*"
  },
  { pattern: /\bglobalThis\b/, reason: "globalThis" },
  { pattern: /\bFunction\s*\(/, reason: "Function()" },
  { pattern: /\beval\s*\(/, reason: "eval()" },
  { pattern: /\bfetch\s*\(/, reason: "fetch()" },
  { pattern: /\bXMLHttpRequest\b/, reason: "XMLHttpRequest" },
  { pattern: /\bWebSocket\b/, reason: "WebSocket" },
  {
    pattern: /\bfs\s*\.\s*(?:read|write|append|unlink|rm|mkdir|readdir|stat|exists|open)/,
    reason: "fs.*"
  }
];
function stripCommentsAndStringsForScan(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n\r]*/g, " ").replace(/'(?:\\.|[^'\\])*'/g, "''").replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/`(?:\\.|[^`\\])*`/g, "``");
}
function normalizeSnippetForSandbox(source) {
  return source.replace(/^\s*import\s+type\b[\s\S]*?(?:from\s+['"][^'"]+['"]\s*;?|;)\s*$/gm, "").replace(/^\s*import\s+(?:[\s\S]*?\bfrom\s+)?['"][^'"]+['"]\s*;?\s*$/gm, "").replace(/^\s*export\s*\{[^}]*\}\s*;?\s*$/gm, "").replace(/^\s*export\s+default\s+/gm, "const __defaultExport = ").replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b|enum\b)/gm, "");
}
function extractSandboxError(err, fallback) {
  if (err instanceof Error && err.message) {
    return err.name && !err.message.startsWith(err.name) ? `${err.name}: ${err.message}` : err.message;
  }
  if (err && typeof err === "object") {
    const maybeErr = err;
    if (typeof maybeErr.message === "string" && maybeErr.message.trim()) {
      const name = typeof maybeErr.name === "string" ? maybeErr.name : "";
      return name && !maybeErr.message.startsWith(name) ? `${name}: ${maybeErr.message}` : maybeErr.message;
    }
  }
  if (typeof err === "string" && err.trim()) return err;
  return fallback;
}
function stripTsSyncFallback(source) {
  const maybeStrip = nodeModule.stripTypeScriptTypes;
  if (typeof maybeStrip === "function") {
    try {
      return maybeStrip(source, { mode: "transform" });
    } catch {
      try {
        return maybeStrip(source, { mode: "strip" });
      } catch {
      }
    }
  }
  return source.replace(/^\s*import\s+type\b[^;\n]*;?\s*$/gm, "").replace(/^\s*export\s+(?:interface|type)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, "").replace(/^\s*(?:interface|type)\s+[A-Za-z0-9_$]+[\s\S]*?(?:\n\}|;)\s*$/gm, "").replace(/\bas\s+[A-Za-z0-9_$.<>[\]|&\s]+(?=[,);}\n])/g, "");
}
async function transpileWithEsbuildOrFallback(source, lang) {
  const isTs = ["ts", "typescript", "tsx"].includes(lang);
  const isJsx = ["jsx", "tsx"].includes(lang);
  if (isTs || isJsx) {
    const esbuild = await import("esbuild");
    const loader = lang === "tsx" ? "tsx" : lang === "jsx" ? "jsx" : "ts";
    const out = await esbuild.transform(source, {
      loader,
      target: "es2022"
    });
    return out.code;
  }
  return source;
}
function wrapInAsyncIifeWithOptionalTailReturn(code) {
  const trimmed = code.trim();
  const candidates = [];
  const withoutTrailingSemi = trimmed.replace(/;+\s*$/, "");
  const splitIdx = Math.max(
    withoutTrailingSemi.lastIndexOf("\n"),
    withoutTrailingSemi.lastIndexOf(";")
  );
  const prefix = splitIdx >= 0 ? withoutTrailingSemi.slice(0, splitIdx + 1) : "";
  const tail = (splitIdx >= 0 ? withoutTrailingSemi.slice(splitIdx + 1) : withoutTrailingSemi).trim();
  if (tail && !/^(?:const|let|var|function|async\s+function|class|if|else|for|while|do|switch|try|catch|finally|throw|return|interface|type|enum|\/\/|\/\*)\b/.test(
    tail
  )) {
    candidates.push(`(async () => {
"use strict";
${prefix}
return (${tail});
})()`);
  }
  candidates.push(`(async () => {
"use strict";
${trimmed}
})()`);
  return candidates;
}
async function prepareCodeForAsyncVm(source, lang) {
  const normalized = normalizeSnippetForSandbox(source);
  try {
    const transpiled = await transpileWithEsbuildOrFallback(normalized, lang);
    const scriptText = `"use strict";
${transpiled}`;
    new vm.Script(scriptText);
    return { compiledScript: scriptText, isAsyncWrapped: false };
  } catch {
  }
  const candidates = wrapInAsyncIifeWithOptionalTailReturn(normalized);
  let lastError;
  for (const wrapped of candidates) {
    try {
      const transpiled = await transpileWithEsbuildOrFallback(wrapped, lang);
      new vm.Script(transpiled);
      return { compiledScript: transpiled, isAsyncWrapped: true };
    } catch (err) {
      lastError = err;
    }
  }
  try {
    const stripped = ["ts", "typescript", "tsx"].includes(lang) ? stripTsSyncFallback(normalized) : normalized;
    const wrappedFallback = `(async () => {
"use strict";
${stripped}
})()`;
    new vm.Script(wrappedFallback);
    return { compiledScript: wrappedFallback, isAsyncWrapped: true };
  } catch (err) {
    throw lastError || err;
  }
}
function serializeSandboxValue(val) {
  if (val === void 0) return "";
  if (typeof val === "string") return val.slice(0, 8e3);
  try {
    return JSON.stringify(val, null, 2).slice(0, 8e3);
  } catch {
    return String(val).slice(0, 8e3);
  }
}
function createSandboxContext(logs, errors, allowTimers, pendingTimers) {
  const pushLog = (arr, args) => {
    if (arr.join("\n").length > 2e4) return;
    const line = args.map((item) => {
      if (typeof item === "string") return item;
      try {
        return JSON.stringify(item);
      } catch {
        return String(item);
      }
    }).join(" ");
    arr.push(line);
  };
  const safeSetTimeout = allowTimers ? (fn, ms, ...args) => {
    const clamped = Math.min(Math.max(0, Number(ms) || 0), 1e3);
    const timer = setTimeout(() => {
      pendingTimers?.delete(timer);
      try {
        fn(...args);
      } catch (err) {
        pushLog(errors, [extractSandboxError(err, "Erro em timer no sandbox.")]);
      }
    }, clamped);
    pendingTimers?.add(timer);
    return timer;
  } : void 0;
  const safeClearTimeout = allowTimers ? (timer) => {
    pendingTimers?.delete(timer);
    clearTimeout(timer);
  } : void 0;
  const sandboxGlobals = Object.assign(/* @__PURE__ */ Object.create(null), {
    console: Object.freeze({
      log: (...args) => pushLog(logs, args),
      info: (...args) => pushLog(logs, args),
      debug: (...args) => pushLog(logs, args),
      warn: (...args) => pushLog(logs, args),
      dir: (...args) => pushLog(logs, args),
      table: (data) => pushLog(logs, [data]),
      error: (...args) => pushLog(errors, args)
    }),
    Math,
    Date,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    Intl,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    ...typeof structuredClone === "function" ? { structuredClone } : {},
    process: void 0,
    require: void 0,
    module: void 0,
    exports: void 0,
    globalThis: void 0,
    global: void 0,
    fetch: void 0,
    XMLHttpRequest: void 0,
    WebSocket: void 0,
    ...safeSetTimeout ? { setTimeout: safeSetTimeout, clearTimeout: safeClearTimeout } : {}
  });
  return vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false }
  });
}
function validateSandboxInput(code, lang) {
  const start = Date.now();
  if (!code.trim()) {
    return {
      earlyReturn: {
        ok: false,
        stdout: "",
        stderr: "Nenhum c\xF3digo fornecido para execu\xE7\xE3o.",
        returnValue: "",
        durationMs: 0
      }
    };
  }
  if (code.length > 32e3) {
    return {
      earlyReturn: {
        ok: false,
        stdout: "",
        stderr: "C\xF3digo excede o limite de 32 KB para execu\xE7\xE3o isolada.",
        returnValue: "",
        durationMs: 0
      }
    };
  }
  if (lang === "json") {
    try {
      const parsed = JSON.parse(code);
      return {
        earlyReturn: {
          ok: true,
          stdout: "JSON v\xE1lido.",
          stderr: "",
          returnValue: JSON.stringify(parsed, null, 2).slice(0, 12e3),
          durationMs: Date.now() - start
        }
      };
    } catch (err) {
      return {
        earlyReturn: {
          ok: false,
          stdout: "",
          stderr: extractSandboxError(err, "JSON inv\xE1lido."),
          returnValue: "",
          durationMs: Date.now() - start
        }
      };
    }
  }
  if (!["js", "javascript", "ecmascript", "mjs", "cjs", "ts", "typescript", "jsx", "tsx"].includes(lang)) {
    return {
      earlyReturn: {
        ok: false,
        stdout: "",
        stderr: `Execu\xE7\xE3o isolada dispon\xEDvel para JavaScript, TypeScript e JSON (recebido: ${lang}). Para interfaces HTML/CSS/React completas, utilize a pr\xE9via ao vivo do KASH Studio.`,
        returnValue: "",
        durationMs: Date.now() - start
      }
    };
  }
  const scannable = stripCommentsAndStringsForScan(code);
  for (const item of BLOCKED_CODE_PATTERNS) {
    if (item.pattern.test(scannable)) {
      return {
        earlyReturn: {
          ok: false,
          stdout: "",
          stderr: `Execu\xE7\xE3o bloqueada por seguran\xE7a (${item.reason}): APIs de sistema, rede ou m\xF3dulos externos n\xE3o s\xE3o permitidos no sandbox isolado.`,
          returnValue: "",
          durationMs: Date.now() - start
        }
      };
    }
  }
  return {};
}
async function runIsolatedCodeSandboxAsync(params) {
  const start = Date.now();
  const lang = (params.language || "javascript").toLowerCase().trim();
  const code = String(params.code || "");
  const check = validateSandboxInput(code, lang);
  if (check.earlyReturn) return check.earlyReturn;
  let compiledScript;
  try {
    const prepared = await prepareCodeForAsyncVm(code, lang);
    compiledScript = prepared.compiledScript;
  } catch (err) {
    return {
      ok: false,
      stdout: "",
      stderr: extractSandboxError(err, "Erro ao transpilar c\xF3digo no sandbox."),
      returnValue: "",
      durationMs: Date.now() - start
    };
  }
  const logs = [];
  const errors = [];
  const pendingTimers = /* @__PURE__ */ new Set();
  const context = createSandboxContext(logs, errors, true, pendingTimers);
  try {
    const rawResult = vm.runInContext(compiledScript, context, {
      timeout: 1500,
      displayErrors: true
    });
    const isPromiseLike = rawResult !== null && (typeof rawResult === "object" || typeof rawResult === "function") && typeof rawResult.then === "function";
    const resolvedResult = isPromiseLike ? await Promise.race([
      Promise.resolve(rawResult),
      new Promise(
        (_, reject) => setTimeout(() => reject(new Error("Promise excedeu o tempo limite de 2s no sandbox.")), 2e3)
      )
    ]) : rawResult;
    return {
      ok: errors.length === 0,
      stdout: logs.join("\n").slice(0, 16e3),
      stderr: errors.join("\n").slice(0, 8e3),
      returnValue: serializeSandboxValue(resolvedResult),
      durationMs: Date.now() - start
    };
  } catch (err) {
    return {
      ok: false,
      stdout: logs.join("\n").slice(0, 16e3),
      stderr: extractSandboxError(err, "Erro durante a execu\xE7\xE3o no sandbox."),
      returnValue: "",
      durationMs: Date.now() - start
    };
  } finally {
    for (const t of pendingTimers) {
      clearTimeout(t);
    }
    pendingTimers.clear();
  }
}
function runSmartCalculator(expression) {
  const cleaned = String(expression || "").trim();
  if (!cleaned || cleaned.length > 500) {
    return {
      ok: false,
      expression: cleaned,
      result: "",
      error: "Express\xE3o matem\xE1tica vazia ou muito longa."
    };
  }
  if (/[^0-9a-zA-Z_+\-*/%^().,\s]/.test(cleaned)) {
    return {
      ok: false,
      expression: cleaned,
      result: "",
      error: "Express\xE3o cont\xE9m caracteres n\xE3o permitidos."
    };
  }
  const normalizedExpr = cleaned.replace(/\^/g, "**");
  const mathCtx = Object.assign(/* @__PURE__ */ Object.create(null), {
    abs: Math.abs,
    acos: Math.acos,
    asin: Math.asin,
    atan: Math.atan,
    ceil: Math.ceil,
    cos: Math.cos,
    exp: Math.exp,
    floor: Math.floor,
    log: Math.log,
    log10: Math.log10,
    max: Math.max,
    min: Math.min,
    pow: Math.pow,
    round: Math.round,
    sin: Math.sin,
    sqrt: Math.sqrt,
    tan: Math.tan,
    PI: Math.PI,
    E: Math.E,
    pct: (valor, taxaPercentual) => valor * taxaPercentual / 100,
    jurosCompostos: (capital, taxaMensalPct, meses) => capital * Math.pow(1 + taxaMensalPct / 100, meses),
    media: (...nums) => nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0
  });
  const ctx = vm.createContext(mathCtx, {
    codeGeneration: { strings: false, wasm: false }
  });
  try {
    const val = vm.runInContext(`"use strict"; (${normalizedExpr})`, ctx, {
      timeout: 300
    });
    if (typeof val === "number" && !Number.isFinite(val)) {
      return {
        ok: false,
        expression: cleaned,
        result: "",
        error: "Resultado num\xE9rico infinito ou indefinido."
      };
    }
    return {
      ok: true,
      expression: cleaned,
      result: typeof val === "object" ? JSON.stringify(val) : String(val)
    };
  } catch (err) {
    return {
      ok: false,
      expression: cleaned,
      result: "",
      error: err instanceof Error ? err.message : "Express\xE3o inv\xE1lida."
    };
  }
}
function logToolAudit(entry) {
  const safeDetail = (entry.detail || "").replace(/[\r\n]+/g, " ").slice(0, 140);
  console.info(
    `[KASH_TOOLS_AUDIT] user=${entry.userId} conv=${entry.conversationId ?? "-"} model=${entry.modelId} tool=${entry.toolName} status=${entry.status} ms=${entry.durationMs}${safeDetail ? ` detail="${safeDetail}"` : ""}`
  );
}

// src/lib/integrationExecutor.ts
async function executeIntegrationRequest(params) {
  const startedAt = Date.now();
  const [integration] = await db.select().from(integrations).where(and2(eq3(integrations.id, params.integrationId), eq3(integrations.userId, params.userId))).limit(1);
  if (!integration) {
    throw new Error("Integra\xE7\xE3o n\xE3o encontrada.");
  }
  if (!integration.active) {
    throw new Error(`A integra\xE7\xE3o "${integration.name}" est\xE1 desativada.`);
  }
  const parsedUrl = await assertSafePublicUrl(integration.endpointUrl);
  if (params.queryParams) {
    for (const [k, v] of Object.entries(params.queryParams)) {
      if (k && typeof v === "string") parsedUrl.searchParams.set(k, v);
    }
  }
  const decryptedHeaders = decryptSecretJson(integration.headersEncrypted);
  const method = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(
    integration.httpMethod.toUpperCase()
  ) ? integration.httpMethod.toUpperCase() : "POST";
  const requestHeaders = {
    "User-Agent": "KASH-IA-Connect/1.0",
    Accept: "application/json, text/plain, */*",
    ...decryptedHeaders
  };
  let bodyStr;
  if (method !== "GET" && params.payload !== void 0) {
    requestHeaders["Content-Type"] = requestHeaders["Content-Type"] || "application/json";
    bodyStr = typeof params.payload === "string" ? params.payload : JSON.stringify(params.payload);
  }
  try {
    const response = await fetch(parsedUrl.toString(), {
      method,
      headers: requestHeaders,
      body: bodyStr,
      signal: AbortSignal.timeout(12e3)
    });
    const rawText = await response.text();
    const preview = rawText.slice(0, 8e3);
    const statusLabel = `${response.status} ${response.statusText || ""}`.trim();
    await db.update(integrations).set({
      lastStatus: response.ok ? `OK (${statusLabel})` : `Erro (${statusLabel})`,
      lastTestedAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq3(integrations.id, integration.id));
    logToolAudit({
      userId: params.userId,
      modelId: "kash-connect",
      toolName: "call_integration",
      status: response.ok ? "success" : "error",
      durationMs: Date.now() - startedAt,
      detail: `${integration.name} -> ${statusLabel}`
    });
    return {
      ok: response.ok,
      status: response.status,
      statusText: statusLabel,
      bodyPreview: preview,
      durationMs: Date.now() - startedAt
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha na requisi\xE7\xE3o externa.";
    await db.update(integrations).set({
      lastStatus: `Falha: ${msg.slice(0, 60)}`,
      lastTestedAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq3(integrations.id, integration.id));
    throw err;
  }
}

// src/lib/documentEngine.ts
import { jsPDF } from "jspdf";
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType
} from "docx";
import ExcelJSImport from "exceljs";
import PptxGenJSImport from "pptxgenjs";
import JSZip from "jszip";
import { extractText } from "unpdf";
var ExcelJS = ExcelJSImport.default || ExcelJSImport;
var PptxGenJS = PptxGenJSImport.default || PptxGenJSImport;
var FORMAT_MIME_MAP = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv;charset=utf-8",
  txt: "text/plain;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  html: "text/html;charset=utf-8",
  zip: "application/zip"
};
function ensureExtension(filename, format) {
  const safe = sanitizeFilename(filename);
  const base = safe.replace(/\.[^.]+$/, "");
  return `${base || "documento_kash"}.${format}`;
}
function escapeCsvCell(val) {
  const s = val === null || val === void 0 ? "" : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
function escapeHtml(raw) {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function sanitizePdfText(raw) {
  if (!raw) return "";
  return raw.replace(/\r\n/g, "\n").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...").replace(/[\u2192\u21D2]/g, "->").replace(/[\u2190\u21D0]/g, "<-").replace(/\u2194/g, "<->").replace(/[\u2713\u2714\u2705]/g, "[OK]").replace(/[\u2717\u2718\u274C]/g, "[X]").replace(/\u2248/g, "~=").replace(/\u2264/g, "<=").replace(/\u2265/g, ">=").replace(/\u2260/g, "!=").replace(/\u00A0/g, " ").replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "").replace(/[^\x09\x0A\x20-\xFF\u20AC\u2022]/g, "");
}
function parseInlineRuns(text2) {
  const clean = sanitizePdfText(text2);
  const runs = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let m;
  while ((m = regex.exec(clean)) !== null) {
    if (m.index > lastIdx) {
      runs.push({ text: clean.slice(lastIdx, m.index), bold: false, code: false });
    }
    const token = m[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      runs.push({ text: token.slice(2, -2), bold: true, code: false });
    } else if (token.startsWith("`") && token.endsWith("`")) {
      runs.push({ text: token.slice(1, -1), bold: false, code: true });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < clean.length) {
    runs.push({ text: clean.slice(lastIdx), bold: false, code: false });
  }
  return runs.length ? runs : [{ text: "", bold: false, code: false }];
}
function parseMarkdownTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => sanitizePdfText(cell.trim()));
}
function isMarkdownTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
  const cells = parseMarkdownTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}
async function generateRealDocument(payload) {
  const format = payload.format;
  const filename = ensureExtension(payload.filename || payload.title || "documento", format);
  const title = (payload.title || filename).trim();
  if (format === "txt" || format === "md") {
    const parts = [];
    if (title) parts.push(format === "md" ? `# ${title}` : title);
    if (payload.subtitle) parts.push(payload.subtitle);
    if (payload.content) parts.push(payload.content);
    for (const sec of payload.sections || []) {
      if (sec.heading) parts.push(format === "md" ? `
## ${sec.heading}` : `
${sec.heading}`);
      if (sec.body) parts.push(sec.body);
      if (sec.bullets?.length) {
        parts.push(sec.bullets.map((b) => `- ${b}`).join("\n"));
      }
      if (sec.table?.headers?.length) {
        if (format === "md") {
          parts.push(`| ${sec.table.headers.join(" | ")} |`);
          parts.push(`| ${sec.table.headers.map(() => "---").join(" | ")} |`);
          for (const row of sec.table.rows || []) {
            parts.push(`| ${row.map((c) => String(c ?? "")).join(" | ")} |`);
          }
        } else {
          parts.push(sec.table.headers.join("	"));
          for (const row of sec.table.rows || []) {
            parts.push(row.map((c) => String(c ?? "")).join("	"));
          }
        }
      }
    }
    const text2 = parts.join("\n\n").trim() || " ";
    return {
      filename,
      mimeType: FORMAT_MIME_MAP[format],
      language: format === "md" ? "markdown" : "text",
      isBinary: false,
      storedContent: text2,
      sizeBytes: Buffer.byteLength(text2, "utf8")
    };
  }
  if (format === "csv") {
    const lines = [];
    const firstSheet = payload.sheets?.[0];
    if (firstSheet) {
      if (firstSheet.columns?.length) {
        lines.push(firstSheet.columns.map(escapeCsvCell).join(","));
      }
      for (const row of firstSheet.rows || []) {
        lines.push(row.map(escapeCsvCell).join(","));
      }
    } else if (payload.sections?.some((s) => s.table)) {
      const table = payload.sections.find((s) => s.table).table;
      lines.push(table.headers.map(escapeCsvCell).join(","));
      for (const row of table.rows || []) {
        lines.push(row.map(escapeCsvCell).join(","));
      }
    } else if (payload.content) {
      lines.push(payload.content.trim());
    }
    const csvText = lines.join("\n") || "coluna_1\n";
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.csv,
      language: "csv",
      isBinary: false,
      storedContent: csvText,
      sizeBytes: Buffer.byteLength(csvText, "utf8")
    };
  }
  if (format === "html") {
    let htmlText = payload.content?.trim() || "";
    if (!/<html[\s>]/i.test(htmlText)) {
      const sectionHtml = (payload.sections || []).map((s) => {
        const h = s.heading ? `<h2>${escapeHtml(s.heading)}</h2>` : "";
        const p = s.body ? `<p>${escapeHtml(s.body).replace(/\n/g, "<br/>")}</p>` : "";
        const ul = s.bullets?.length ? `<ul>${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : "";
        return `<section>${h}${p}${ul}</section>`;
      }).join("\n");
      htmlText = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 900px; margin: 40px auto; padding: 0 20px; line-height: 1.65; color: #0f172a; background: #f8fafc; }
    h1 { font-size: 28px; margin-bottom: 6px; }
    h2 { font-size: 20px; margin-top: 28px; color: #1e293b; }
    section { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px; margin-top: 16px; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  ${payload.subtitle ? `<p>${escapeHtml(payload.subtitle)}</p>` : ""}
  ${htmlText ? `<div>${htmlText}</div>` : ""}
  ${sectionHtml}
</body>
</html>`;
    }
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.html,
      language: "html",
      isBinary: false,
      storedContent: htmlText,
      sizeBytes: Buffer.byteLength(htmlText, "utf8")
    };
  }
  if (format === "pdf") {
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const marginX = 46;
    const topMargin = 50;
    const bottomMargin = 52;
    const maxW = pageWidth - marginX * 2;
    let y = topMargin;
    const safeTitle = sanitizePdfText(title);
    const safeSubtitle = sanitizePdfText(payload.subtitle || "");
    const addNewPage = () => {
      doc.addPage();
      y = topMargin + 14;
    };
    const ensureSpace = (needed) => {
      if (y + needed > pageHeight - bottomMargin) {
        addNewPage();
        return true;
      }
      return false;
    };
    const drawInlineParagraph = (rawText, opts = {}) => {
      const xStart = opts.x ?? marginX;
      const boxW = opts.width ?? maxW;
      const fontSize = opts.fontSize ?? 10.5;
      const lineHeight = opts.lineHeight ?? Math.round(fontSize * 1.48);
      const color = opts.color ?? [30, 41, 59];
      const runs = parseInlineRuns(rawText);
      const words = [];
      for (const run of runs) {
        const parts = run.text.split(/(\s+)/);
        for (let i = 0; i < parts.length; i++) {
          const part = parts[i];
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            if (words.length > 0) words[words.length - 1].spaceAfter = true;
          } else {
            words.push({
              word: part,
              bold: Boolean(opts.baseBold || run.bold),
              code: run.code,
              spaceAfter: false
            });
          }
        }
      }
      if (words.length === 0) {
        y += Math.round(lineHeight * 0.55);
        return;
      }
      const measurePiece = (piece, includeSpace) => {
        doc.setFont(piece.code ? "courier" : "helvetica", piece.bold ? "bold" : "normal");
        doc.setFontSize(piece.code ? fontSize - 0.5 : fontSize);
        return doc.getTextWidth(piece.word + (includeSpace && piece.spaceAfter ? " " : ""));
      };
      const lines = [];
      let currentLine = [];
      let currentW = 0;
      for (const piece of words) {
        const w = measurePiece(piece, true);
        if (currentLine.length > 0 && currentW + w > boxW) {
          lines.push(currentLine);
          currentLine = [piece];
          currentW = measurePiece(piece, true);
        } else {
          currentLine.push(piece);
          currentW += w;
        }
      }
      if (currentLine.length > 0) lines.push(currentLine);
      for (const linePieces of lines) {
        ensureSpace(lineHeight);
        let cursorX = xStart;
        for (let i = 0; i < linePieces.length; i++) {
          const p = linePieces[i];
          const isLast = i === linePieces.length - 1;
          const textOut = p.word + (!isLast && p.spaceAfter ? " " : "");
          doc.setFont(p.code ? "courier" : "helvetica", p.bold ? "bold" : "normal");
          doc.setFontSize(p.code ? fontSize - 0.5 : fontSize);
          if (p.code) {
            const tw = doc.getTextWidth(p.word);
            doc.setFillColor(241, 245, 249);
            doc.roundedRect(cursorX - 2, y - fontSize + 1.5, tw + 4, fontSize + 2.5, 2, 2, "F");
            doc.setTextColor(15, 23, 42);
          } else {
            doc.setTextColor(color[0], color[1], color[2]);
          }
          doc.text(textOut, cursorX, y);
          cursorX += doc.getTextWidth(textOut);
        }
        y += lineHeight;
      }
    };
    const drawPdfTable = (headersRaw, rowsRaw) => {
      const colCount = Math.max(
        headersRaw.length,
        ...rowsRaw.map((r) => Array.isArray(r) ? r.length : 0),
        1
      );
      const headers = Array.from(
        { length: colCount },
        (_, i) => sanitizePdfText(String(headersRaw[i] ?? `Coluna ${i + 1}`))
      );
      const rows = rowsRaw.map(
        (r) => Array.from({ length: colCount }, (_, i) => sanitizePdfText(String(r?.[i] ?? "")))
      );
      const weights = Array.from({ length: colCount }, (_, cIdx) => {
        let maxLen = Math.max(headers[cIdx].length, 6);
        for (const row of rows.slice(0, 25)) {
          maxLen = Math.max(maxLen, Math.min(row[cIdx].length, 44));
        }
        return Math.min(Math.max(maxLen, 8), 42);
      });
      const weightSum = weights.reduce((a, b) => a + b, 0) || colCount;
      const minColW = Math.min(54, maxW / colCount);
      let colWidths = weights.map((w) => Math.max(minColW, w / weightSum * maxW));
      const widthSum = colWidths.reduce((a, b) => a + b, 0);
      colWidths = colWidths.map((w) => w / widthSum * maxW);
      const cellPadX = 7;
      const cellPadY = 6;
      const lineH = 12.5;
      const renderHeaderRow = () => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(9.2);
        const wrappedHeader = headers.map(
          (h, i) => doc.splitTextToSize(h, Math.max(18, colWidths[i] - cellPadX * 2))
        );
        const maxLines = Math.max(1, ...wrappedHeader.map((l) => l.length));
        const rowH = maxLines * lineH + cellPadY * 2;
        ensureSpace(rowH + 14);
        doc.setFillColor(15, 23, 42);
        doc.rect(marginX, y, maxW, rowH, "F");
        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.5);
        doc.rect(marginX, y, maxW, rowH, "S");
        let cx = marginX;
        doc.setTextColor(255, 255, 255);
        for (let i = 0; i < colCount; i++) {
          const lines = wrappedHeader[i];
          lines.forEach((ln, li) => {
            doc.text(ln, cx + cellPadX, y + cellPadY + 9 + li * lineH);
          });
          if (i > 0) {
            doc.setDrawColor(51, 65, 85);
            doc.line(cx, y, cx, y + rowH);
          }
          cx += colWidths[i];
        }
        y += rowH;
      };
      y += 4;
      renderHeaderRow();
      rows.forEach((row, rIdx) => {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        const wrappedCells = row.map((cell, i) => {
          const lines = doc.splitTextToSize(cell || "-", Math.max(18, colWidths[i] - cellPadX * 2));
          return lines.length ? lines : [""];
        });
        const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
        const rowH = maxLines * lineH + cellPadY * 2;
        if (y + rowH > pageHeight - bottomMargin) {
          addNewPage();
          renderHeaderRow();
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
        }
        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginX, y, maxW, rowH, "F");
        } else {
          doc.setFillColor(255, 255, 255);
          doc.rect(marginX, y, maxW, rowH, "F");
        }
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.5);
        doc.rect(marginX, y, maxW, rowH, "S");
        let cx = marginX;
        doc.setTextColor(30, 41, 59);
        for (let i = 0; i < colCount; i++) {
          if (i > 0) {
            doc.line(cx, y, cx, y + rowH);
          }
          wrappedCells[i].forEach((ln, li) => {
            doc.text(ln, cx + cellPadX, y + cellPadY + 9 + li * lineH);
          });
          cx += colWidths[i];
        }
        y += rowH;
      });
      y += 8;
    };
    const drawHeading = (text2, level) => {
      const cleanH = sanitizePdfText(text2).replace(/\*\*/g, "");
      if (!cleanH) return;
      const size = level === 1 ? 14.5 : level === 2 ? 12.5 : 11;
      const lh = level === 1 ? 19 : level === 2 ? 17 : 15;
      y += level === 1 ? 8 : 5;
      ensureSpace(lh + 18);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(size);
      doc.setTextColor(15, 23, 42);
      const lines = doc.splitTextToSize(cleanH, maxW - (level === 2 ? 8 : 0));
      if (level === 2) {
        doc.setFillColor(37, 99, 235);
        doc.rect(marginX, y - size + 3, 3, lines.length * lh - 2, "F");
      }
      for (const ln of lines) {
        ensureSpace(lh);
        doc.text(ln, marginX + (level === 2 ? 9 : 0), y);
        y += lh;
      }
      if (level === 1) {
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.7);
        doc.line(marginX, y - 4, marginX + maxW, y - 4);
        y += 4;
      } else {
        y += 2;
      }
    };
    const drawMarkdownText = (rawMarkdown) => {
      const lines = sanitizePdfText(rawMarkdown).split("\n");
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        const trimmed = line.trim();
        if (!trimmed) {
          y += 5;
          i++;
          continue;
        }
        if (trimmed.startsWith("```")) {
          const codeLines = [];
          i++;
          while (i < lines.length && !lines[i].trim().startsWith("```")) {
            codeLines.push(lines[i]);
            i++;
          }
          i++;
          const wrappedCode = [];
          doc.setFont("courier", "normal");
          doc.setFontSize(8.8);
          for (const cl of codeLines) {
            const parts = doc.splitTextToSize(cl || " ", maxW - 20);
            wrappedCode.push(...parts);
          }
          const codeLineH = 12;
          let idx = 0;
          while (idx < wrappedCode.length) {
            const availLines = Math.max(
              2,
              Math.floor((pageHeight - bottomMargin - y - 16) / codeLineH)
            );
            if (availLines < 2) {
              addNewPage();
              continue;
            }
            const slice = wrappedCode.slice(idx, idx + availLines);
            const boxH = slice.length * codeLineH + 14;
            doc.setFillColor(241, 245, 249);
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.6);
            doc.roundedRect(marginX, y, maxW, boxH, 4, 4, "FD");
            doc.setFont("courier", "normal");
            doc.setFontSize(8.8);
            doc.setTextColor(15, 23, 42);
            slice.forEach((cl, li) => {
              doc.text(cl, marginX + 10, y + 14 + li * codeLineH);
            });
            y += boxH + 6;
            idx += slice.length;
          }
          continue;
        }
        if (/^([-*_]){3,}$/.test(trimmed)) {
          ensureSpace(12);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.6);
          doc.line(marginX, y + 3, marginX + maxW, y + 3);
          y += 10;
          i++;
          continue;
        }
        const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
        if (hMatch) {
          const lvl = Math.min(3, hMatch[1].length);
          drawHeading(hMatch[2], lvl);
          i++;
          continue;
        }
        if (trimmed.includes("|") && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1])) {
          const headers = parseMarkdownTableRow(trimmed);
          i += 2;
          const rows = [];
          while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
            rows.push(parseMarkdownTableRow(lines[i]));
            i++;
          }
          drawPdfTable(headers, rows);
          continue;
        }
        if (trimmed.startsWith(">")) {
          const quoteParts = [];
          while (i < lines.length && lines[i].trim().startsWith(">")) {
            quoteParts.push(lines[i].trim().replace(/^>\s?/, ""));
            i++;
          }
          const quoteText = quoteParts.join(" ");
          doc.setFont("helvetica", "normal");
          doc.setFontSize(10);
          const qLines = doc.splitTextToSize(quoteText.replace(/\*\*/g, ""), maxW - 24);
          const boxH = qLines.length * 14.5 + 14;
          ensureSpace(boxH + 4);
          doc.setFillColor(239, 246, 255);
          doc.roundedRect(marginX, y, maxW, boxH, 4, 4, "F");
          doc.setFillColor(37, 99, 235);
          doc.rect(marginX, y, 3.5, boxH, "F");
          y += 14;
          drawInlineParagraph(quoteText, {
            x: marginX + 12,
            width: maxW - 20,
            fontSize: 10,
            lineHeight: 14.5,
            color: [30, 58, 138]
          });
          y += 8;
          continue;
        }
        const bulletMatch = trimmed.match(/^[-*\u2022]\s+(.+)$/);
        const numMatch = trimmed.match(/^(\d+[.)])\s+(.+)$/);
        if (bulletMatch || numMatch) {
          const marker = numMatch ? numMatch[1] : "\u2022";
          const itemText = bulletMatch ? bulletMatch[1] : numMatch[2];
          ensureSpace(16);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(10.5);
          doc.setTextColor(37, 99, 235);
          doc.text(marker, marginX + 6, y);
          drawInlineParagraph(itemText, {
            x: marginX + (numMatch ? 24 : 18),
            width: maxW - (numMatch ? 24 : 18),
            fontSize: 10.5,
            lineHeight: 15,
            color: [30, 41, 59]
          });
          y += 2;
          i++;
          continue;
        }
        const paraLines = [trimmed];
        i++;
        while (i < lines.length) {
          const nxt = lines[i].trim();
          if (!nxt || nxt.startsWith("```") || nxt.startsWith("#") || nxt.startsWith(">") || /^[-*\u2022]\s+/.test(nxt) || /^\d+[.)]\s+/.test(nxt) || /^([-*_]){3,}$/.test(nxt) || nxt.includes("|") && i + 1 < lines.length && isMarkdownTableSeparator(lines[i + 1])) {
            break;
          }
          paraLines.push(nxt);
          i++;
        }
        drawInlineParagraph(paraLines.join(" "), {
          x: marginX,
          width: maxW,
          fontSize: 10.5,
          lineHeight: 15.5,
          color: [30, 41, 59]
        });
        y += 4;
      }
    };
    doc.setFillColor(37, 99, 235);
    doc.rect(0, 0, pageWidth, 6, "F");
    const dateLabel = (/* @__PURE__ */ new Date()).toLocaleDateString("pt-BR");
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(marginX, 24, 114, 18, 4, 4, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(29, 78, 216);
    doc.text("KASH IA  \xB7  DOCUMENTO", marginX + 8, 35.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    const dateW = doc.getTextWidth(`Gerado em ${dateLabel}`);
    doc.text(`Gerado em ${dateLabel}`, pageWidth - marginX - dateW, 35.5);
    y = 66;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(19);
    doc.setTextColor(15, 23, 42);
    const titleLines = doc.splitTextToSize(safeTitle, maxW);
    for (const line of titleLines) {
      ensureSpace(24);
      doc.text(line, marginX, y);
      y += 23;
    }
    if (safeSubtitle) {
      y += 2;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.setTextColor(71, 85, 105);
      const subLines = doc.splitTextToSize(safeSubtitle, maxW);
      for (const line of subLines) {
        ensureSpace(16);
        doc.text(line, marginX, y);
        y += 16;
      }
    }
    y += 4;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(1);
    doc.line(marginX, y, marginX + maxW, y);
    y += 18;
    if (payload.content) {
      drawMarkdownText(payload.content);
      y += 6;
    }
    for (const sec of payload.sections || []) {
      if (sec.heading) {
        drawHeading(sec.heading, 2);
      }
      if (sec.body) {
        drawMarkdownText(sec.body);
      }
      if (sec.bullets?.length) {
        for (const b of sec.bullets) {
          ensureSpace(16);
          doc.setFont("helvetica", "bold");
          doc.setFontSize(10.5);
          doc.setTextColor(37, 99, 235);
          doc.text("\u2022", marginX + 6, y);
          drawInlineParagraph(String(b ?? ""), {
            x: marginX + 18,
            width: maxW - 18,
            fontSize: 10.5,
            lineHeight: 15,
            color: [30, 41, 59]
          });
          y += 2;
        }
        y += 4;
      }
      if (sec.table?.headers?.length) {
        drawPdfTable(sec.table.headers, sec.table.rows || []);
      }
      y += 6;
    }
    const totalPages = doc.getNumberOfPages();
    const shortHeaderTitle = safeTitle.length > 62 ? `${safeTitle.slice(0, 59)}...` : safeTitle;
    for (let p = 1; p <= totalPages; p++) {
      doc.setPage(p);
      if (p > 1) {
        doc.setFillColor(37, 99, 235);
        doc.rect(0, 0, pageWidth, 4, "F");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.2);
        doc.setTextColor(100, 116, 139);
        doc.text(shortHeaderTitle, marginX, 26);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.5);
        doc.line(marginX, 32, marginX + maxW, 32);
      }
      const footerY = pageHeight - 26;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(marginX, footerY - 12, marginX + maxW, footerY - 12);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(100, 116, 139);
      doc.text("KASH IA  \xB7  Documento gerado com formata\xE7\xE3o executiva", marginX, footerY);
      const pageStr = `P\xE1gina ${p} de ${totalPages}`;
      const pageStrW = doc.getTextWidth(pageStr);
      doc.text(pageStr, pageWidth - marginX - pageStrW, footerY);
    }
    const arrayBuf = doc.output("arraybuffer");
    const buf2 = Buffer.from(arrayBuf);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.pdf,
      language: "pdf",
      isBinary: true,
      storedContent: buf2.toString("base64"),
      sizeBytes: buf2.byteLength
    };
  }
  if (format === "docx") {
    const children = [
      new Paragraph({
        text: title,
        heading: HeadingLevel.TITLE
      })
    ];
    if (payload.subtitle) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: payload.subtitle, italics: true, size: 22 })]
        })
      );
    }
    if (payload.content) {
      for (const line of payload.content.split(/\r?\n/)) {
        children.push(
          new Paragraph({
            children: [new TextRun({ text: line, size: 22 })]
          })
        );
      }
    }
    for (const sec of payload.sections || []) {
      if (sec.heading) {
        children.push(
          new Paragraph({
            text: sec.heading,
            heading: HeadingLevel.HEADING_1
          })
        );
      }
      if (sec.body) {
        for (const line of sec.body.split(/\r?\n/)) {
          children.push(
            new Paragraph({
              children: [new TextRun({ text: line, size: 22 })]
            })
          );
        }
      }
      for (const b of sec.bullets || []) {
        children.push(
          new Paragraph({
            text: b,
            bullet: { level: 0 }
          })
        );
      }
      if (sec.table?.headers?.length) {
        const headerRow = new TableRow({
          children: sec.table.headers.map(
            (h) => new TableCell({
              children: [
                new Paragraph({
                  children: [new TextRun({ text: String(h), bold: true, size: 20 })]
                })
              ]
            })
          )
        });
        const bodyRows = (sec.table.rows || []).map(
          (row) => new TableRow({
            children: row.map(
              (cell) => new TableCell({
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: String(cell ?? ""), size: 20 })]
                  })
                ]
              })
            )
          })
        );
        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...bodyRows]
          })
        );
      }
    }
    const wordDoc = new Document({
      sections: [{ properties: {}, children }]
    });
    const buf2 = await Packer.toBuffer(wordDoc);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.docx,
      language: "docx",
      isBinary: true,
      storedContent: buf2.toString("base64"),
      sizeBytes: buf2.byteLength
    };
  }
  if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "KASH IA";
    workbook.created = /* @__PURE__ */ new Date();
    const sheetsInput = payload.sheets?.length ? payload.sheets : payload.sections?.some((s) => s.table) ? payload.sections.filter((s) => s.table).map((s, idx) => ({
      name: (s.heading || `Planilha ${idx + 1}`).slice(0, 30),
      columns: s.table.headers,
      rows: s.table.rows
    })) : [
      {
        name: "Dados",
        columns: ["T\xEDtulo", "Conte\xFAdo"],
        rows: (payload.content || title).split(/\r?\n/).filter(Boolean).map((line, i) => [`Linha ${i + 1}`, line])
      }
    ];
    for (const sInput of sheetsInput) {
      const safeSheetName = (sInput.name || "Dados").replace(/[\\/*?:[\]]/g, "").slice(0, 31) || "Dados";
      const sheet = workbook.addWorksheet(safeSheetName);
      if (sInput.columns?.length) {
        const headerRow = sheet.addRow(sInput.columns);
        headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
        headerRow.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FF1E293B" }
        };
      }
      for (const row of sInput.rows || []) {
        sheet.addRow(row);
      }
      sheet.columns.forEach((col) => {
        col.width = 22;
      });
    }
    const arrayBuf = await workbook.xlsx.writeBuffer();
    const buf2 = Buffer.from(arrayBuf);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.xlsx,
      language: "xlsx",
      isBinary: true,
      storedContent: buf2.toString("base64"),
      sizeBytes: buf2.byteLength
    };
  }
  if (format === "pptx") {
    const pptx = new PptxGenJS();
    pptx.layout = "LAYOUT_16x9";
    pptx.author = "KASH IA";
    pptx.title = title;
    const slidesData = payload.slides?.length ? payload.slides : [
      {
        title,
        subtitle: payload.subtitle || "Apresenta\xE7\xE3o gerada pela KASH IA"
      },
      ...(payload.sections || []).map((s) => ({
        title: s.heading || title,
        body: s.body,
        bullets: s.bullets
      }))
    ];
    if (slidesData.length === 1 && payload.content) {
      slidesData.push({
        title: "Conte\xFAdo Principal",
        body: payload.content
      });
    }
    slidesData.forEach((slideSpec, idx) => {
      const slide = pptx.addSlide();
      slide.background = { color: "141519" };
      if (idx === 0) {
        slide.addText(slideSpec.title || title, {
          x: 0.7,
          y: 1.9,
          w: 8.6,
          h: 1.2,
          fontSize: 32,
          bold: true,
          color: "F8FAFC"
        });
        if (slideSpec.subtitle || payload.subtitle) {
          slide.addText(slideSpec.subtitle || payload.subtitle || "", {
            x: 0.7,
            y: 3.1,
            w: 8.6,
            h: 0.8,
            fontSize: 16,
            color: "94A3B8"
          });
        }
      } else {
        slide.addText(slideSpec.title || `Slide ${idx + 1}`, {
          x: 0.6,
          y: 0.45,
          w: 8.8,
          h: 0.7,
          fontSize: 24,
          bold: true,
          color: "F8FAFC"
        });
        let topY = 1.3;
        if (slideSpec.body) {
          slide.addText(slideSpec.body, {
            x: 0.6,
            y: topY,
            w: 8.8,
            h: slideSpec.bullets?.length ? 1.5 : 3.6,
            fontSize: 15,
            color: "CBD5E1",
            valign: "top"
          });
          topY += 1.65;
        }
        if (slideSpec.bullets?.length) {
          slide.addText(
            slideSpec.bullets.map((b) => ({
              text: b,
              options: { bullet: true, breakLine: true }
            })),
            {
              x: 0.65,
              y: topY,
              w: 8.7,
              h: 3.4,
              fontSize: 15,
              color: "E2E8F0",
              valign: "top"
            }
          );
        }
      }
      if (slideSpec.notes) {
        slide.addNotes(slideSpec.notes);
      }
    });
    const out = await pptx.write({ outputType: "nodebuffer" });
    const buf2 = Buffer.isBuffer(out) ? out : Buffer.from(out);
    return {
      filename,
      mimeType: FORMAT_MIME_MAP.pptx,
      language: "pptx",
      isBinary: true,
      storedContent: buf2.toString("base64"),
      sizeBytes: buf2.byteLength
    };
  }
  const zip = new JSZip();
  if (payload.files?.length) {
    for (const entry of payload.files) {
      zip.file(sanitizeFilename(entry.path), entry.content ?? "");
    }
  } else {
    zip.file(sanitizeFilename(`${title}.md`), payload.content || `# ${title}
`);
  }
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return {
    filename,
    mimeType: FORMAT_MIME_MAP.zip,
    language: "zip",
    isBinary: true,
    storedContent: buf.toString("base64"),
    sizeBytes: buf.byteLength
  };
}
async function extractServerAttachmentText(att) {
  if (att.textPreview && att.textPreview.trim()) {
    return att.textPreview.slice(0, 32e3);
  }
  if (!att.dataBase64) return null;
  const lowerName = (att.name || "").toLowerCase();
  const mime = (att.mimeType || "").toLowerCase();
  try {
    if (mime.startsWith("text/") || mime === "application/json" || mime === "application/javascript" || mime === "application/typescript" || mime === "application/xml") {
      return Buffer.from(att.dataBase64, "base64").toString("utf-8").slice(0, 32e3);
    }
    if (lowerName.endsWith(".pdf") || mime === "application/pdf") {
      const buf = Buffer.from(att.dataBase64, "base64");
      const result = await extractText(new Uint8Array(buf), { mergePages: true });
      const text2 = Array.isArray(result.text) ? result.text.join("\n") : String(result.text || "");
      return text2.trim().slice(0, 32e3) || "(PDF sem texto selecion\xE1vel extra\xEDvel)";
    }
    if (lowerName.endsWith(".docx") || mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
      const zip = await JSZip.loadAsync(Buffer.from(att.dataBase64, "base64"));
      const docXml = await zip.file("word/document.xml")?.async("string");
      if (docXml) {
        return docXml.replace(/<w:p[^>]*>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim().slice(0, 32e3);
      }
    }
    if (lowerName.endsWith(".xlsx") || mime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
      const workbook = new ExcelJS.Workbook();
      const rawBuf = Buffer.from(att.dataBase64, "base64");
      await workbook.xlsx.load(rawBuf);
      const chunks = [];
      workbook.eachSheet((sheet) => {
        chunks.push(`### Aba: ${sheet.name}`);
        let rowCount = 0;
        sheet.eachRow((row) => {
          if (rowCount >= 180) return;
          const values = row.values.slice(1).map(
            (v) => v === null || v === void 0 ? "" : typeof v === "object" && v && "result" in v ? String(v.result ?? "") : String(v)
          );
          chunks.push(values.join(" | "));
          rowCount += 1;
        });
      });
      return chunks.join("\n").slice(0, 32e3);
    }
    if (lowerName.endsWith(".zip") || mime.includes("zip")) {
      const zip = await JSZip.loadAsync(Buffer.from(att.dataBase64, "base64"));
      const entries = Object.values(zip.files);
      const lines = [`Conte\xFAdo do arquivo ZIP (${entries.length} entradas):`];
      let totalExtracted = 0;
      let count = 0;
      for (const entry of entries) {
        if (entry.dir) continue;
        count += 1;
        if (count > 35) {
          lines.push(`... e mais ${entries.length - count + 1} arquivos.`);
          break;
        }
        lines.push(`- ${entry.name}`);
        const isTextExt = /\.(txt|md|json|html|css|js|jsx|ts|tsx|py|sql|csv|xml|yml|yaml|java|kt|gradle)$/i.test(
          entry.name
        );
        if (isTextExt && totalExtracted < 24e3) {
          const text2 = await entry.async("string");
          const slice = text2.slice(0, 3500);
          totalExtracted += slice.length;
          lines.push(`\`\`\`
${slice}
\`\`\``);
        }
      }
      return lines.join("\n").slice(0, 32e3);
    }
  } catch (err) {
    console.warn("Falha ao extrair texto de anexo:", att.name, err);
  }
  return null;
}
function buildAndroidCapacitorScaffold(params) {
  const safePkg = params.packageId.replace(/[^a-z0-9.]/gi, "").toLowerCase() || "com.kashia.app";
  const appName = params.appName.trim() || "MeuAppKash";
  const hasPackageJson = params.files.some((f) => f.path === "package.json");
  const extras = [
    {
      path: "capacitor.config.json",
      content: JSON.stringify(
        {
          appId: safePkg,
          appName,
          webDir: "dist",
          bundledWebRuntime: false,
          android: {
            allowMixedContent: false
          }
        },
        null,
        2
      )
    },
    {
      path: "android/app/src/main/AndroidManifest.xml",
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <application
    android:allowBackup="true"
    android:label="${appName}"
    android:supportsRtl="true"
    android:theme="@style/Theme.AppCompat.DayNight.NoActionBar">
    <activity
      android:name=".MainActivity"
      android:exported="true"
      android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`
    },
    {
      path: "android/app/build.gradle",
      content: `plugins {
    id 'com.android.application'
}

android {
    namespace "${safePkg}"
    compileSdk 35

    defaultConfig {
        applicationId "${safePkg}"
        minSdk 24
        targetSdk 35
        versionCode 1
        versionName "1.0.0"
    }

    buildTypes {
        release {
            minifyEnabled false
        }
    }
}
`
    },
    {
      path: "BUILD_ANDROID_APK.md",
      content: `# Como gerar o APK de ${appName}

1. Instale as depend\xEAncias:
   \`npm install\`
2. Gere o build web:
   \`npm run build\`
3. Sincronize com Capacitor Android:
   \`npx cap add android && npx cap sync android\`
4. Compile o APK no Android Studio ou via Gradle:
   \`cd android && ./gradlew assembleDebug\`
   O APK ficar\xE1 em \`android/app/build/outputs/apk/debug/app-debug.apk\`.
`
    }
  ];
  if (!hasPackageJson) {
    extras.push({
      path: "package.json",
      content: JSON.stringify(
        {
          name: appName.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
          version: "1.0.0",
          private: true,
          scripts: {
            build: "vite build",
            "android:sync": "npx cap sync android"
          },
          dependencies: {
            "@capacitor/core": "^6.1.0",
            "@capacitor/android": "^6.1.0"
          }
        },
        null,
        2
      )
    });
  }
  return [...params.files, ...extras];
}

// src/lib/platformPlans.ts
import { and as and3, desc as desc2, eq as eq4, gte, sql as sql2 } from "drizzle-orm";
init_schema();
var ALL_FEATURE_KEYS = [
  { key: "basic_chat", label: "Chat e Ferramentas Gratuitas", description: "Conversas, calculadora, tradu\xE7\xE3o, resumos e estudo." },
  { key: "web_search", label: "Pesquisa na Internet", description: "Busca web em tempo real e leitura de p\xE1ginas." },
  { key: "image_generation", label: "Gera\xE7\xE3o de Imagens", description: "Cria\xE7\xE3o, edi\xE7\xE3o e varia\xE7\xE3o de imagens com IA." },
  { key: "video_generation", label: "V\xEDdeos IA & Edi\xE7\xE3o CapCut", description: "Cria\xE7\xE3o e edi\xE7\xE3o de v\xEDdeos MP4 com filtros, cortes, velocidade e legendas." },
  { key: "app_builder", label: "Programa\xE7\xE3o e Apps", description: "Cria\xE7\xE3o de aplicativos, sites e exporta\xE7\xE3o Android/ZIP." },
  { key: "document_generation", label: "Gera\xE7\xE3o de Documentos", description: "Arquivos reais em PDF, DOCX, XLSX, PPTX e ZIP." },
  { key: "advanced_memory", label: "Mem\xF3ria Avan\xE7ada", description: "Mem\xF3rias ilimitadas e segmentadas por projeto." },
  { key: "advanced_models", label: "Modelos Pro", description: "Acesso a Gemini 4 Thinking, GPT-OSS 120B, Cohere Command A, Nemotron Ultra/VL e GPT Mini." },
  { key: "ultra_models", label: "Modelos Ultra", description: "Acesso completo a Gemini 4 XHIGH, GPT-4.1, GPT-4o, Claude Sonnet/Opus e Command A Reasoning." },
  { key: "agents", label: "Agentes Inteligentes", description: "KASH Agents personalizados e colabora\xE7\xE3o multi-agente." },
  { key: "automations", label: "Automa\xE7\xF5es Avan\xE7adas", description: "Tarefas agendadas recorrentes e KASH Connect." },
  { key: "studio_ai", label: "KASH Studio com IA", description: "Edi\xE7\xE3o assistida de projetos e pr\xE9via em tempo real." },
  { key: "priority_queue", label: "Prioridade de Utiliza\xE7\xE3o", description: "Roteamento priorit\xE1rio quando suportado pelo provedor." }
];
var FREE_BASIC_MEMORY_LIMIT = 10;
var FREE_CLAUDE_MODEL_ID = "anthropic/claude-haiku-5-5";
var FREE_CLAUDE_DAILY_LIMIT = 15;
var DEFAULT_PLAN_DEFINITIONS = {
  free: {
    id: "free",
    name: "FREE",
    audience: "Acesso gratuito com limites b\xE1sicos e ferramentas essenciais",
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: "brl",
    stripePriceIdMonthly: "",
    stripePriceIdAnnual: "",
    dailyMessages: 40,
    dailyImages: 10,
    dailyVideos: 10,
    monthlyTokens: 3e5,
    maxAgents: 6,
    maxAutomations: 5,
    storageLimitMb: 50,
    allowedFeatures: [
      "basic_chat",
      "web_search",
      "image_generation",
      "video_generation",
      "app_builder",
      "document_generation",
      "agents",
      "automations",
      "studio_ai"
    ],
    features: [
      "Privil\xE9gio padr\xE3o: Gemini 4 Flash/Lite, Llama 3.3 70B, Qwen 3 32B, Gemma 4, Nemotron 3.5 Lightning, ERNIE 5.5 Flash, Flint v1 e Cohere R7B",
      "Claude Haiku incluso gratuitamente (limite de 15 usos/dia)",
      "10 cria\xE7\xF5es gr\xE1tis/dia de fotos/imagens (FLUX.1, Gemini Imagen, SD 3.5) e 10 de v\xEDdeos/edi\xE7\xE3o CapCut (filtros, cortes e legendas)",
      "PDFs executivos com tabelas e formata\xE7\xE3o avan\xE7ada, DOCX, XLSX, PPTX e ZIP liberados no Free",
      "KASH Studio (Codex), cria\xE7\xE3o de apps/ZIP/Android, KASH Agents (6), Automa\xE7\xE3o (5) e Connect",
      "At\xE9 40 mensagens/dia, 10 mem\xF3rias b\xE1sicas, Pesquisa Web e 50 MB no KASH Cloud"
    ]
  },
  pro: {
    id: "pro",
    name: "PRO",
    audience: "Privil\xE9gio intermedi\xE1rio para criadores e produtividade cont\xEDnua",
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: "brl",
    stripePriceIdMonthly: "",
    stripePriceIdAnnual: "",
    dailyMessages: 500,
    dailyImages: 100,
    dailyVideos: 30,
    monthlyTokens: 4e6,
    maxAgents: 25,
    maxAutomations: 25,
    storageLimitMb: 500,
    allowedFeatures: [
      "basic_chat",
      "web_search",
      "image_generation",
      "video_generation",
      "app_builder",
      "document_generation",
      "advanced_memory",
      "advanced_models",
      "agents",
      "automations",
      "studio_ai"
    ],
    features: [
      "Privil\xE9gio intermedi\xE1rio: Gemini 4 Thinking, GPT-OSS 120B, Command A, Nemotron Ultra 550B, Nemotron 3.5 Super VL, GPT-4.1 Mini e Claude Haiku",
      "500 mensagens/dia, 100 imagens/dia (multi-motor 2K + estilos), 30 v\xEDdeos/edi\xE7\xF5es CapCut/dia e 4M tokens/m\xEAs (ciclo mensal)",
      "PDFs executivos com tabelas, cabe\xE7alhos e pagina\xE7\xE3o, DOCX, XLSX, PPTX, KASH Agents (25) e Automa\xE7\xE3o (25)",
      "Cria\xE7\xE3o de aplicativos, sites, ZIP/Android e KASH Studio IA",
      "Mem\xF3ria avan\xE7ada ilimitada por projeto e 500 MB no KASH Cloud"
    ]
  },
  ultra: {
    id: "ultra",
    name: "ULTRA",
    audience: "Plano mais completo: privil\xE9gio m\xE1ximo e prioridade absoluta sobre os usos",
    monthlyPriceCents: 0,
    annualPriceCents: 0,
    currency: "brl",
    stripePriceIdMonthly: "",
    stripePriceIdAnnual: "",
    dailyMessages: 3e3,
    dailyImages: 400,
    dailyVideos: 100,
    monthlyTokens: 25e6,
    maxAgents: 100,
    maxAutomations: 100,
    storageLimitMb: 2048,
    allowedFeatures: [
      "basic_chat",
      "web_search",
      "image_generation",
      "video_generation",
      "app_builder",
      "document_generation",
      "advanced_memory",
      "advanced_models",
      "ultra_models",
      "agents",
      "automations",
      "studio_ai",
      "priority_queue"
    ],
    features: [
      "Privil\xE9gio m\xE1ximo sobre os usos: Gemini 4 Racioc\xEDnio M\xE1ximo (XHIGH), GPT-4.1, GPT-4o, Claude Opus/Sonnet e Command A Reasoning",
      "3.000 mensagens/dia, 400 imagens/dia (2K + multi-motor), 100 v\xEDdeos/edi\xE7\xF5es CapCut/dia e 25M tokens/m\xEAs (ciclo mensal)",
      "Fila VIP priorit\xE1ria em chat, PDFs executivos, gera\xE7\xE3o de imagens/v\xEDdeos, apps e KASH Studio",
      "Agentes Inteligentes multi-etapa at\xE9 100 agentes, 100 rotinas e 2 GB no Cloud",
      "Prioridade m\xE1xima de utiliza\xE7\xE3o e auditoria avan\xE7ada de consumo"
    ]
  }
};
var KASH_PLANS = {
  free: {
    ...DEFAULT_PLAN_DEFINITIONS.free,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false
  },
  pro: {
    ...DEFAULT_PLAN_DEFINITIONS.pro,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false
  },
  ultra: {
    ...DEFAULT_PLAN_DEFINITIONS.ultra,
    stripeMonthlyConfigured: false,
    stripeAnnualConfigured: false
  }
};
function normalizePlanId(raw) {
  const val = String(raw || "").toLowerCase().trim();
  if (val === "pro") return "pro";
  if (val === "ultra" || val === "enterprise") return "ultra";
  return "free";
}
function getEnvPriceId(plan, interval) {
  if (plan === "pro" && interval === "monthly") return (process.env.STRIPE_PRICE_PRO_MONTHLY || "").trim();
  if (plan === "pro" && interval === "annual") return (process.env.STRIPE_PRICE_PRO_ANNUAL || "").trim();
  if (plan === "ultra" && interval === "monthly") return (process.env.STRIPE_PRICE_ULTRA_MONTHLY || "").trim();
  if (plan === "ultra" && interval === "annual") return (process.env.STRIPE_PRICE_ULTRA_ANNUAL || "").trim();
  return "";
}
var seededPlanConfigs = false;
async function ensurePlanConfigsSeeded() {
  if (seededPlanConfigs) return;
  const order = ["free", "pro", "ultra"];
  for (const id of order) {
    const def = DEFAULT_PLAN_DEFINITIONS[id];
    await db.insert(planConfigs).values({
      id: def.id,
      name: def.name,
      audience: def.audience,
      monthlyPriceCents: def.monthlyPriceCents,
      annualPriceCents: def.annualPriceCents,
      currency: def.currency,
      stripePriceIdMonthly: getEnvPriceId(id, "monthly"),
      stripePriceIdAnnual: getEnvPriceId(id, "annual"),
      dailyMessages: def.dailyMessages,
      dailyImages: def.dailyImages,
      dailyVideos: def.dailyVideos,
      monthlyTokens: def.monthlyTokens,
      maxAgents: def.maxAgents,
      maxAutomations: def.maxAutomations,
      storageLimitMb: def.storageLimitMb,
      allowedFeatures: def.allowedFeatures,
      features: def.features
    }).onConflictDoNothing();
  }
  const allRows = await db.select().from(planConfigs);
  for (const row of allRows) {
    const id = normalizePlanId(row.id);
    const curFeatures = Array.isArray(row.features) ? row.features : [];
    const hasMistral = curFeatures.some((f) => /mistral/i.test(f));
    const hasOldClaude = curFeatures.some((f) => /claude\s*(3\.5|4\.5)/i.test(f));
    const hasVideoCopy = curFeatures.some((f) => /v[íi]deo/i.test(f));
    if (id === "free") {
      const curAllowed = Array.isArray(row.allowedFeatures) ? row.allowedFeatures : [];
      const requiredFreeFeatures = [
        "basic_chat",
        "web_search",
        "image_generation",
        "video_generation",
        "app_builder",
        "document_generation",
        "agents",
        "automations",
        "studio_ai"
      ];
      const missingFreeFeatures = requiredFreeFeatures.filter((f) => !curAllowed.includes(f));
      const needsImageLimit = row.dailyImages !== DEFAULT_PLAN_DEFINITIONS.free.dailyImages;
      const needsVideoLimit = row.dailyVideos !== DEFAULT_PLAN_DEFINITIONS.free.dailyVideos;
      const needsAgentLimit = (row.maxAgents ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.maxAgents;
      const needsAutoLimit = (row.maxAutomations ?? 0) < DEFAULT_PLAN_DEFINITIONS.free.maxAutomations;
      const hasAgentsCopy = curFeatures.some((f) => /agents|marketplace|connect/i.test(f));
      const hasCapcutCopy = curFeatures.some((f) => /capcut/i.test(f));
      const hasPrivilegeCopy = curFeatures.some((f) => /privilégio/i.test(f));
      const hasExpandedFreeModels = curFeatures.some((f) => /nemotron 3\.5 lightning|ernie 5\.5/i.test(f));
      const hasPdfExecutiveCopy = curFeatures.some((f) => /pdfs executivos/i.test(f));
      if (missingFreeFeatures.length > 0 || needsImageLimit || needsVideoLimit || needsAgentLimit || needsAutoLimit || !hasAgentsCopy || !hasCapcutCopy || !hasPrivilegeCopy || !hasExpandedFreeModels || !hasVideoCopy || !hasPdfExecutiveCopy || hasMistral || hasOldClaude) {
        const nextAllowed = Array.from(/* @__PURE__ */ new Set([...curAllowed, ...requiredFreeFeatures]));
        await db.update(planConfigs).set({
          dailyImages: DEFAULT_PLAN_DEFINITIONS.free.dailyImages,
          dailyVideos: DEFAULT_PLAN_DEFINITIONS.free.dailyVideos,
          maxAgents: Math.max(row.maxAgents ?? 0, DEFAULT_PLAN_DEFINITIONS.free.maxAgents),
          maxAutomations: Math.max(row.maxAutomations ?? 0, DEFAULT_PLAN_DEFINITIONS.free.maxAutomations),
          allowedFeatures: nextAllowed,
          features: DEFAULT_PLAN_DEFINITIONS.free.features,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq4(planConfigs.id, "free"));
      }
    } else if (id === "pro") {
      const curAllowed = Array.isArray(row.allowedFeatures) ? row.allowedFeatures : [];
      const requiredProFeatures = ["agents", "automations", "video_generation", "document_generation", "image_generation"];
      const missingPro = requiredProFeatures.filter((f) => !curAllowed.includes(f));
      const needsProLimits = (row.maxAgents ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.maxAgents || (row.maxAutomations ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.maxAutomations || (row.dailyImages ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.dailyImages || (row.dailyVideos ?? 0) < DEFAULT_PLAN_DEFINITIONS.pro.dailyVideos;
      const hasPrivilegeCopy = curFeatures.some((f) => /privilégio/i.test(f));
      const hasCapcutCopy = curFeatures.some((f) => /capcut/i.test(f));
      const hasExpandedProModels = curFeatures.some((f) => /nemotron 3\.5 super vl/i.test(f));
      const hasPdfExecutiveCopy = curFeatures.some((f) => /pdfs executivos/i.test(f));
      if (missingPro.length > 0 || needsProLimits || !hasPrivilegeCopy || !hasCapcutCopy || !hasExpandedProModels || !hasVideoCopy || !hasPdfExecutiveCopy || hasMistral || hasOldClaude) {
        await db.update(planConfigs).set({
          audience: DEFAULT_PLAN_DEFINITIONS.pro.audience,
          dailyImages: Math.max(row.dailyImages ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.dailyImages),
          dailyVideos: Math.max(row.dailyVideos ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.dailyVideos),
          maxAgents: Math.max(row.maxAgents ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.maxAgents),
          maxAutomations: Math.max(row.maxAutomations ?? 0, DEFAULT_PLAN_DEFINITIONS.pro.maxAutomations),
          allowedFeatures: Array.from(/* @__PURE__ */ new Set([...curAllowed, ...requiredProFeatures])),
          features: DEFAULT_PLAN_DEFINITIONS.pro.features,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq4(planConfigs.id, "pro"));
      }
    } else if (id === "ultra") {
      const curAllowed = Array.isArray(row.allowedFeatures) ? row.allowedFeatures : [];
      const missingUltraVideo = !curAllowed.includes("video_generation");
      const needsUltraLimits = (row.dailyImages ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.dailyImages || (row.dailyVideos ?? 0) < DEFAULT_PLAN_DEFINITIONS.ultra.dailyVideos;
      const hasPrivilegeCopy = curFeatures.some((f) => /privilégio/i.test(f));
      const hasCapcutCopy = curFeatures.some((f) => /capcut/i.test(f));
      const hasExpandedUltraModels = curFeatures.some((f) => /xhigh|gpt-4\.1/i.test(f));
      const hasPdfExecutiveCopy = curFeatures.some((f) => /pdfs executivos/i.test(f));
      if (missingUltraVideo || needsUltraLimits || !hasPrivilegeCopy || !hasCapcutCopy || !hasExpandedUltraModels || !hasVideoCopy || !hasPdfExecutiveCopy || hasMistral || hasOldClaude) {
        await db.update(planConfigs).set({
          audience: DEFAULT_PLAN_DEFINITIONS.ultra.audience,
          dailyImages: Math.max(row.dailyImages ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.dailyImages),
          dailyVideos: Math.max(row.dailyVideos ?? 0, DEFAULT_PLAN_DEFINITIONS.ultra.dailyVideos),
          allowedFeatures: Array.from(/* @__PURE__ */ new Set([...curAllowed, "video_generation", "document_generation", "image_generation"])),
          features: DEFAULT_PLAN_DEFINITIONS.ultra.features,
          updatedAt: /* @__PURE__ */ new Date()
        }).where(eq4(planConfigs.id, "ultra"));
      }
    }
  }
  seededPlanConfigs = true;
}
function buildAnnualVariantForPlan(base) {
  if (base.id === "pro") {
    const dailyMessages = Math.max(Math.round(base.dailyMessages * 1.5), 750);
    const dailyImages = Math.max(Math.round(base.dailyImages * 1.5), 150);
    const dailyVideos = Math.max(Math.round((base.dailyVideos || 30) * 1.66), 50);
    const monthlyTokens = Math.max(Math.round(base.monthlyTokens * 1.5), 6e6);
    const maxAgents = Math.max(base.maxAgents + 10, 35);
    const maxAutomations = Math.max(base.maxAutomations + 10, 35);
    const storageLimitMb = Math.max(Math.round(base.storageLimitMb * 1.5), 750);
    const allowedFeatures = Array.from(
      /* @__PURE__ */ new Set([...base.allowedFeatures, "priority_queue"])
    );
    return {
      dailyMessages,
      dailyImages,
      dailyVideos,
      monthlyTokens,
      maxAgents,
      maxAutomations,
      storageLimitMb,
      privilegeLabel: "Privil\xE9gio elevado + Fila priorit\xE1ria (Ciclo Anual)",
      allowedFeatures,
      features: [
        "Privil\xE9gio elevado (Anual): +50% de uso di\xE1rio/mensal e prioridade na fila",
        `${dailyMessages.toLocaleString("pt-BR")} mensagens/dia, ${dailyImages} imagens/dia, ${dailyVideos} v\xEDdeos/edi\xE7\xF5es CapCut/dia e ${(monthlyTokens / 1e6).toFixed(0)}M tokens/m\xEAs`,
        "Gemini 4 Thinking, GPT-OSS 120B, Command A, Nemotron Ultra/VL e GPT-4.1 Mini liberados",
        `PDFs executivos, gera\xE7\xE3o de imagens multi-motor 2K, ${maxAgents} agentes e ${maxAutomations} rotinas`,
        `Mem\xF3ria avan\xE7ada ilimitada por projeto e ${storageLimitMb} MB no KASH Cloud`
      ]
    };
  }
  if (base.id === "ultra") {
    const dailyMessages = Math.max(Math.round(base.dailyMessages * 5 / 3), 5e3);
    const dailyImages = Math.max(Math.round(base.dailyImages * 1.5), 600);
    const dailyVideos = Math.max(Math.round((base.dailyVideos || 100) * 1.6), 160);
    const monthlyTokens = Math.max(Math.round(base.monthlyTokens * 1.6), 4e7);
    const maxAgents = Math.max(base.maxAgents + 50, 150);
    const maxAutomations = Math.max(base.maxAutomations + 50, 150);
    const storageLimitMb = Math.max(base.storageLimitMb * 2, 4096);
    const allowedFeatures = Array.from(
      /* @__PURE__ */ new Set([...base.allowedFeatures, "priority_queue", "ultra_models"])
    );
    return {
      dailyMessages,
      dailyImages,
      dailyVideos,
      monthlyTokens,
      maxAgents,
      maxAutomations,
      storageLimitMb,
      privilegeLabel: "Privil\xE9gio supremo absoluto + Fila VIP m\xE1xima (Ciclo Anual)",
      allowedFeatures,
      features: [
        "Privil\xE9gio supremo (Anual): prioridade absoluta e m\xE1xima capacidade em toda a plataforma",
        `${dailyMessages.toLocaleString("pt-BR")} mensagens/dia, ${dailyImages} imagens/dia, ${dailyVideos} v\xEDdeos/edi\xE7\xF5es CapCut/dia e ${(monthlyTokens / 1e6).toFixed(0)}M tokens/m\xEAs`,
        "Acesso total e priorit\xE1rio a todos os modelos topo (Gemini 4 XHIGH, GPT-4.1, Claude Opus/Sonnet, Command A Reasoning)",
        `Capacidade m\xE1xima: ${maxAgents} agentes, ${maxAutomations} automa\xE7\xF5es e ${Math.round(storageLimitMb / 1024)} GB no Cloud`,
        "Roteamento VIP dedicado em chat, PDFs executivos, v\xEDdeos CapCut, apps, imagens 2K e KASH Studio"
      ]
    };
  }
  return void 0;
}
function applyBillingIntervalPrivileges(plan, billingInterval) {
  const baseLabel = plan.id === "ultra" ? "Privil\xE9gio m\xE1ximo + Fila VIP (Ciclo Mensal)" : plan.id === "pro" ? "Privil\xE9gio intermedi\xE1rio (Ciclo Mensal)" : "Privil\xE9gio padr\xE3o (Plano Gratuito)";
  const annualVariant = plan.annualVariant ?? buildAnnualVariantForPlan(plan);
  if (billingInterval === "annual" && annualVariant && plan.id !== "free") {
    return {
      ...plan,
      dailyMessages: annualVariant.dailyMessages,
      dailyImages: annualVariant.dailyImages,
      dailyVideos: annualVariant.dailyVideos,
      monthlyTokens: annualVariant.monthlyTokens,
      maxAgents: annualVariant.maxAgents,
      maxAutomations: annualVariant.maxAutomations,
      storageLimitMb: annualVariant.storageLimitMb,
      allowedFeatures: annualVariant.allowedFeatures,
      features: annualVariant.features,
      privilegeLabel: annualVariant.privilegeLabel,
      annualVariant
    };
  }
  return {
    ...plan,
    privilegeLabel: plan.privilegeLabel || baseLabel,
    ...annualVariant ? { annualVariant } : {}
  };
}
function mapRowToPlanDefinition(row) {
  const id = normalizePlanId(row.id);
  const envMonthly = getEnvPriceId(id, "monthly");
  const envAnnual = getEnvPriceId(id, "annual");
  const monthlyId = envMonthly || (row.stripePriceIdMonthly || "").trim();
  const annualId = envAnnual || (row.stripePriceIdAnnual || "").trim();
  const validFeatureSet = new Set(ALL_FEATURE_KEYS.map((f) => f.key));
  const allowedFeatures = Array.isArray(row.allowedFeatures) ? row.allowedFeatures.filter((f) => validFeatureSet.has(f)) : DEFAULT_PLAN_DEFINITIONS[id].allowedFeatures;
  const base = {
    id,
    name: row.name,
    audience: row.audience,
    monthlyPriceCents: row.monthlyPriceCents ?? 0,
    annualPriceCents: row.annualPriceCents ?? 0,
    currency: (row.currency || "brl").toLowerCase(),
    stripePriceIdMonthly: monthlyId,
    stripePriceIdAnnual: annualId,
    stripeMonthlyConfigured: Boolean(monthlyId),
    stripeAnnualConfigured: Boolean(annualId),
    dailyMessages: row.dailyMessages,
    dailyImages: row.dailyImages,
    dailyVideos: row.dailyVideos ?? DEFAULT_PLAN_DEFINITIONS[id].dailyVideos,
    monthlyTokens: row.monthlyTokens,
    maxAgents: row.maxAgents,
    maxAutomations: row.maxAutomations,
    storageLimitMb: row.storageLimitMb,
    allowedFeatures,
    features: Array.isArray(row.features) && row.features.length > 0 ? row.features : DEFAULT_PLAN_DEFINITIONS[id].features
  };
  return applyBillingIntervalPrivileges(base, "monthly");
}
async function getAllPlanConfigs(options) {
  await ensurePlanConfigsSeeded();
  const rows = await db.select().from(planConfigs);
  const byId = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const def = mapRowToPlanDefinition(row);
    byId.set(def.id, def);
  }
  const ordered = ["free", "pro", "ultra"];
  return ordered.map((id) => {
    const def = byId.get(id) ?? applyBillingIntervalPrivileges(
      {
        ...DEFAULT_PLAN_DEFINITIONS[id],
        stripeMonthlyConfigured: Boolean(getEnvPriceId(id, "monthly")),
        stripeAnnualConfigured: Boolean(getEnvPriceId(id, "annual"))
      },
      "monthly"
    );
    if (options?.includeRawPriceIds) return def;
    return {
      ...def,
      stripePriceIdMonthly: "",
      stripePriceIdAnnual: ""
    };
  });
}
async function getPlanConfigById(planId, options) {
  const all = await getAllPlanConfigs(options);
  return all.find((p) => p.id === planId) ?? all[0];
}
async function resolveServerPriceId(planId, billingInterval) {
  const plan = await getPlanConfigById(planId, { includeRawPriceIds: true });
  return billingInterval === "annual" ? plan.stripePriceIdAnnual : plan.stripePriceIdMonthly;
}
async function resolvePlanFromPriceId(priceId) {
  const clean = (priceId || "").trim();
  if (!clean) return null;
  const all = await getAllPlanConfigs({ includeRawPriceIds: true });
  for (const p of all) {
    if (p.id === "free") continue;
    if (p.stripePriceIdMonthly && p.stripePriceIdMonthly === clean) {
      return { plan: p.id, billingInterval: "monthly" };
    }
    if (p.stripePriceIdAnnual && p.stripePriceIdAnnual === clean) {
      return { plan: p.id, billingInterval: "annual" };
    }
  }
  return null;
}
function estimateModelRatesMicrosPer1M(modelId) {
  if (modelId.includes("gpt-4o-mini") || modelId.includes("gpt-4.1-mini") || modelId.includes("haiku") || modelId.includes("lite")) {
    return { input: 15e4, output: 6e5 };
  }
  if (modelId.includes("gpt-4o") || modelId.includes("gpt-4.1") || modelId.includes("sonnet") || modelId.includes("opus")) {
    return { input: 25e5, output: 1e7 };
  }
  if (modelId.includes("groq") || modelId.includes("openrouter") || modelId.includes("cohere") || modelId.includes("gemma") || modelId.includes("nemotron") || modelId.includes("llama") || modelId.includes("qwen")) {
    return { input: 5e4, output: 15e4 };
  }
  if (modelId.includes("image")) {
    return { input: 5e5, output: 15e6 };
  }
  return { input: 15e4, output: 6e5 };
}
function estimateTokens(text2) {
  const clean = String(text2 || "");
  return Math.max(1, Math.ceil(clean.length / 4));
}
async function getOrCreateUserSubscriptionRow(userId) {
  const [existing] = await db.select().from(subscriptions).where(eq4(subscriptions.userId, userId)).limit(1);
  if (existing) {
    return existing;
  }
  const [legacy] = await db.select().from(userSubscriptions).where(eq4(userSubscriptions.userId, userId)).limit(1);
  const initialPlan = legacy ? "free" : "free";
  const [inserted] = await db.insert(subscriptions).values({
    userId,
    plan: initialPlan,
    billingInterval: "none",
    status: "active",
    cancelAtPeriodEnd: false
  }).onConflictDoNothing({ target: subscriptions.userId }).returning();
  if (inserted) return inserted;
  const [refetched] = await db.select().from(subscriptions).where(eq4(subscriptions.userId, userId)).limit(1);
  return refetched;
}
function computeEffectivePlanFromSubscription(sub) {
  const plan = normalizePlanId(sub.plan);
  if (plan === "free") {
    return { effectivePlan: "free", isExpired: false, isEntitlementActive: true };
  }
  const nowMs = Date.now();
  const periodEndMs = sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : null;
  const isExpired = Boolean(periodEndMs && periodEndMs <= nowMs);
  const statusOk = sub.status === "active" || sub.status === "trialing";
  if (statusOk && !isExpired) {
    return { effectivePlan: plan, isExpired: false, isEntitlementActive: true };
  }
  return { effectivePlan: "free", isExpired, isEntitlementActive: false };
}
async function getOrCreateUserPlan(userId) {
  const sub = await getOrCreateUserSubscriptionRow(userId);
  const { effectivePlan, isEntitlementActive } = computeEffectivePlanFromSubscription(sub);
  const basePlan = await getPlanConfigById(effectivePlan);
  const effectiveInterval = effectivePlan === "free" || !isEntitlementActive ? "none" : sub.billingInterval;
  return applyBillingIntervalPrivileges(basePlan, effectiveInterval);
}
async function recordUsageLog(params) {
  const inTok = Math.max(0, Math.round(params.inputTokens || 0));
  const outTok = Math.max(0, Math.round(params.outputTokens || 0));
  const rates = estimateModelRatesMicrosPer1M(params.modelId || "gemini-4-hydrogen");
  const baseImageMicros = params.actionType === "image" ? 2e4 : params.actionType === "video" ? 4e4 : 0;
  const costMicros = baseImageMicros + Math.round(inTok / 1e6 * rates.input + outTok / 1e6 * rates.output);
  await db.insert(usageLogs).values({
    userId: params.userId,
    actionType: params.actionType,
    modelId: params.modelId || "gemini-4-hydrogen",
    inputTokens: inTok,
    outputTokens: outTok,
    estimatedCostUsd: costMicros,
    detail: (params.detail || "").slice(0, 180)
  });
}
async function getUserUsageStats(userId) {
  const now = /* @__PURE__ */ new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const [todayRows, claudeTodayRows, monthRows, storageRows, agentCountRows, autoCountRows, memoryCountRows, recentLogs] = await Promise.all([
    db.select({
      actionType: usageLogs.actionType,
      cnt: sql2`count(*)::int`
    }).from(usageLogs).where(and3(eq4(usageLogs.userId, userId), gte(usageLogs.createdAt, startOfDay))).groupBy(usageLogs.actionType),
    db.select({ cnt: sql2`count(*)::int` }).from(usageLogs).where(
      and3(
        eq4(usageLogs.userId, userId),
        gte(usageLogs.createdAt, startOfDay),
        sql2`${usageLogs.modelId} ILIKE 'anthropic/%haiku%'`
      )
    ),
    db.select({
      totalTokens: sql2`coalesce(sum(${usageLogs.inputTokens} + ${usageLogs.outputTokens}), 0)::int`,
      totalCostMicros: sql2`coalesce(sum(${usageLogs.estimatedCostUsd}), 0)::int`,
      totalActions: sql2`count(*)::int`
    }).from(usageLogs).where(and3(eq4(usageLogs.userId, userId), gte(usageLogs.createdAt, startOfMonth))),
    Promise.all([
      db.select({
        totalBytes: sql2`coalesce(sum(${workspaceFiles.sizeBytes}), 0)::int`,
        fileCount: sql2`count(*)::int`
      }).from(workspaceFiles).where(
        and3(
          eq4(workspaceFiles.userId, userId),
          sql2`${workspaceFiles.mediaAssetId} IS NULL`
        )
      ),
      db.select({
        totalBytes: sql2`coalesce(sum(${mediaAssets.sizeBytes}), 0)::int`,
        mediaCount: sql2`count(*)::int`
      }).from(mediaAssets).where(eq4(mediaAssets.userId, userId))
    ]).then(([wfRows, maRows]) => [
      {
        totalBytes: (wfRows[0]?.totalBytes || 0) + (maRows[0]?.totalBytes || 0),
        fileCount: (wfRows[0]?.fileCount || 0) + (maRows[0]?.mediaCount || 0)
      }
    ]),
    db.select({ cnt: sql2`count(*)::int` }).from(agents).where(eq4(agents.userId, userId)),
    db.select({ cnt: sql2`count(*)::int` }).from(automations).where(eq4(automations.userId, userId)),
    db.select({ cnt: sql2`count(*)::int` }).from(memories).where(eq4(memories.userId, userId)),
    db.select().from(usageLogs).where(eq4(usageLogs.userId, userId)).orderBy(desc2(usageLogs.createdAt)).limit(20)
  ]);
  let dailyMessages = 0;
  let dailyImages = 0;
  let dailyVideos = 0;
  for (const row of todayRows) {
    if (row.actionType === "image") dailyImages += row.cnt;
    if (row.actionType === "video") dailyVideos += row.cnt;
    if (row.actionType === "chat" || row.actionType === "agent" || row.actionType === "automation" || row.actionType === "voice") {
      dailyMessages += row.cnt;
    }
  }
  const dailyClaudeUses = claudeTodayRows[0]?.cnt || 0;
  const monthly = monthRows[0] || { totalTokens: 0, totalCostMicros: 0, totalActions: 0 };
  const storage = storageRows[0] || { totalBytes: 0, fileCount: 0 };
  return {
    dailyMessages,
    dailyImages,
    dailyVideos,
    dailyClaudeUses,
    freeClaudeDailyLimit: FREE_CLAUDE_DAILY_LIMIT,
    monthlyTokens: monthly.totalTokens,
    monthlyCostUsd: Number((monthly.totalCostMicros / 1e6).toFixed(4)),
    monthlyActions: monthly.totalActions,
    storageBytes: storage.totalBytes,
    fileCount: storage.fileCount,
    agentsCount: agentCountRows[0]?.cnt || 0,
    automationsCount: autoCountRows[0]?.cnt || 0,
    memoriesCount: memoryCountRows[0]?.cnt || 0,
    recentLogs
  };
}
function requiredPlanForFeature(feature) {
  if (feature === "ultra_models" || feature === "priority_queue") {
    return "ultra";
  }
  if (feature === "basic_chat" || feature === "image_generation" || feature === "video_generation" || feature === "web_search" || feature === "app_builder" || feature === "document_generation" || feature === "agents" || feature === "automations" || feature === "studio_ai") {
    return "free";
  }
  return "pro";
}
async function checkUserFeatureAccess(userId, feature) {
  const plan = await getOrCreateUserPlan(userId);
  if (plan.allowedFeatures.includes(feature)) {
    return { allowed: true, plan };
  }
  const reqPlan = requiredPlanForFeature(feature);
  const featureMeta = ALL_FEATURE_KEYS.find((f) => f.key === feature);
  const label = featureMeta?.label || feature;
  return {
    allowed: false,
    plan,
    requiredPlan: reqPlan,
    reason: `O recurso "${label}" requer o plano KASH ${reqPlan.toUpperCase()} (seu plano atual: ${plan.name}). Fa\xE7a upgrade em KASH Premium.`
  };
}
var ULTRA_MODEL_IDS = /* @__PURE__ */ new Set([
  "gemini-4-hydrogen-xhigh",
  "openai/gpt-4o",
  "openai/gpt-4.1",
  "anthropic/claude-sonnet-5-5",
  "anthropic/claude-sonnet-4-5",
  "anthropic/claude-opus-5-5",
  "cohere/command-a-reasoning"
]);
var PRO_MODEL_IDS = /* @__PURE__ */ new Set([
  "gemini-4-hydrogen-thinking",
  "groq/gpt-oss-120b",
  "cohere/command-a",
  "openrouter/nemotron-3-ultra",
  "openrouter/nemotron-3.5-super-vl",
  "openai/gpt-4o-mini",
  "openai/gpt-4.1-mini"
]);
function getModelRequiredFeature(modelId) {
  if (ULTRA_MODEL_IDS.has(modelId)) return "ultra_models";
  if (PRO_MODEL_IDS.has(modelId)) return "advanced_models";
  return null;
}
async function checkModelAccess(userId, modelId) {
  const reqFeature = getModelRequiredFeature(modelId);
  if (!reqFeature) {
    const plan = await getOrCreateUserPlan(userId);
    return { allowed: true, plan };
  }
  return checkUserFeatureAccess(userId, reqFeature);
}
function getToolRequiredFeature(toolId) {
  switch (toolId) {
    case "image_generation":
      return "image_generation";
    case "video_generation":
      return "video_generation";
    case "web_search":
      return "web_search";
    case "app_builder":
    case "coding":
    case "sandbox":
      return "app_builder";
    case "file_creation":
    case "presentation":
    case "spreadsheet":
    case "file_converter":
      return "document_generation";
    default:
      return null;
  }
}
async function checkUserQuota(userId, action, extraBytes = 0, modelId) {
  const [plan, stats] = await Promise.all([
    getOrCreateUserPlan(userId),
    getUserUsageStats(userId)
  ]);
  if (action === "image") {
    if (!plan.allowedFeatures.includes("image_generation")) {
      return {
        allowed: false,
        plan,
        reason: `Gera\xE7\xE3o de imagens n\xE3o est\xE1 habilitada para o plano ${plan.name}.`
      };
    }
    if (stats.dailyImages >= plan.dailyImages) {
      return {
        allowed: false,
        plan,
        reason: `Limite di\xE1rio de ${plan.dailyImages} cria\xE7\xF5es de imagem do plano ${plan.name} atingido. Atualize seu plano em KASH Premium para gerar mais imagens.`
      };
    }
  }
  if (action === "video") {
    if (!plan.allowedFeatures.includes("video_generation")) {
      return {
        allowed: false,
        plan,
        reason: `Gera\xE7\xE3o de v\xEDdeos n\xE3o est\xE1 habilitada para o plano ${plan.name}.`
      };
    }
    const videoLimit = plan.dailyVideos ?? 10;
    if ((stats.dailyVideos ?? 0) >= videoLimit) {
      return {
        allowed: false,
        plan,
        reason: `Limite di\xE1rio de ${videoLimit} cria\xE7\xF5es/edi\xE7\xF5es de v\xEDdeo do plano ${plan.name} atingido. Atualize seu plano em KASH Premium para continuar.`
      };
    }
  }
  if (action === "agent" && !plan.allowedFeatures.includes("agents")) {
    return {
      allowed: false,
      plan,
      reason: `Agentes inteligentes est\xE3o dispon\xEDveis no plano KASH ULTRA (plano atual: ${plan.name}).`
    };
  }
  if (action === "automation" && !plan.allowedFeatures.includes("automations")) {
    return {
      allowed: false,
      plan,
      reason: `Automa\xE7\xF5es programadas requerem o plano KASH ULTRA (plano atual: ${plan.name}).`
    };
  }
  if ((action === "chat" || action === "agent" || action === "automation" || action === "voice") && stats.dailyMessages >= plan.dailyMessages) {
    return {
      allowed: false,
      plan,
      reason: `Limite di\xE1rio de intera\xE7\xF5es (${plan.dailyMessages}) do plano ${plan.name} atingido. Atualize seu plano em KASH Premium.`
    };
  }
  if (action === "chat" && plan.id === "free" && (modelId === FREE_CLAUDE_MODEL_ID || modelId === "anthropic/claude-3-5-haiku-latest" || modelId && modelId.toLowerCase().includes("anthropic/claude-haiku")) && stats.dailyClaudeUses >= FREE_CLAUDE_DAILY_LIMIT) {
    return {
      allowed: false,
      plan,
      reason: `Limite di\xE1rio de ${FREE_CLAUDE_DAILY_LIMIT} usos do Claude Haiku no plano FREE atingido. Assine o KASH PRO ou ULTRA para uso ampliado ou selecione outro modelo gratuito.`
    };
  }
  if (action !== "storage" && action !== "memory_create" && stats.monthlyTokens >= plan.monthlyTokens) {
    return {
      allowed: false,
      plan,
      reason: `Cota mensal de tokens (${plan.monthlyTokens.toLocaleString("pt-BR")}) do plano ${plan.name} atingida.`
    };
  }
  if (action === "storage") {
    const limitBytes = plan.storageLimitMb * 1024 * 1024;
    if (stats.storageBytes + extraBytes > limitBytes) {
      return {
        allowed: false,
        plan,
        reason: `Espa\xE7o do KASH Cloud (${plan.storageLimitMb} MB no plano ${plan.name}) atingido.`
      };
    }
  }
  if (action === "agent_create") {
    if (!plan.allowedFeatures.includes("agents")) {
      return {
        allowed: false,
        plan,
        reason: `Cria\xE7\xE3o de agentes inteligentes est\xE1 dispon\xEDvel no plano KASH ULTRA.`
      };
    }
    if (stats.agentsCount >= plan.maxAgents) {
      return {
        allowed: false,
        plan,
        reason: `Limite de agentes (${plan.maxAgents}) do plano ${plan.name} atingido.`
      };
    }
  }
  if (action === "automation_create") {
    if (!plan.allowedFeatures.includes("automations") && stats.automationsCount >= plan.maxAutomations) {
      return {
        allowed: false,
        plan,
        reason: `Automa\xE7\xF5es avan\xE7adas est\xE3o dispon\xEDveis no plano KASH ULTRA.`
      };
    }
    if (stats.automationsCount >= plan.maxAutomations) {
      return {
        allowed: false,
        plan,
        reason: `Limite de automa\xE7\xF5es (${plan.maxAutomations}) do plano ${plan.name} atingido.`
      };
    }
  }
  if (action === "memory_create") {
    if (!plan.allowedFeatures.includes("advanced_memory") && stats.memoriesCount >= FREE_BASIC_MEMORY_LIMIT) {
      return {
        allowed: false,
        plan,
        reason: `O plano ${plan.name} permite at\xE9 ${FREE_BASIC_MEMORY_LIMIT} mem\xF3rias b\xE1sicas. Assine o KASH PRO ou ULTRA para Mem\xF3ria Avan\xE7ada ilimitada.`
      };
    }
  }
  return { allowed: true, plan };
}

// src/lib/kashToolsEngine.ts
var execFileAsync = promisify(execFile);
var TOOL_LABELS = {
  web_search: "Pesquisa na Web",
  read_webpage: "Leitura de P\xE1gina Web",
  generate_image: "Gera\xE7\xE3o / Edi\xE7\xE3o de Foto e Imagem",
  generate_video: "V\xEDdeos IA & CapCut Studio",
  analyze_uploaded_image: "Leitura Visual / OCR de Imagem",
  generate_document: "Gera\xE7\xE3o Real de Documento",
  create_project: "Cria\xE7\xE3o de Aplicativo / Projeto",
  workspace_file_manager: "Gerenciador e Conversor de Arquivos",
  execute_code_sandbox: "Execu\xE7\xE3o Isolada de C\xF3digo",
  smart_calculator: "Calculadora Inteligente",
  generate_diagram: "Gerador de Fluxograma e Diagrama",
  create_prompt_pack: "Engenharia de Prompts",
  create_project_plan: "Planejamento de Projeto e Tarefas",
  call_integration: "Integra\xE7\xE3o KASH Connect"
};
function guessMimeFromExt(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    txt: "text/plain;charset=utf-8",
    md: "text/markdown;charset=utf-8",
    html: "text/html;charset=utf-8",
    css: "text/css;charset=utf-8",
    js: "application/javascript;charset=utf-8",
    jsx: "text/javascript;charset=utf-8",
    ts: "application/typescript;charset=utf-8",
    tsx: "text/typescript;charset=utf-8",
    py: "text/x-python;charset=utf-8",
    json: "application/json;charset=utf-8",
    csv: "text/csv;charset=utf-8",
    xml: "application/xml;charset=utf-8",
    svg: "image/svg+xml",
    sql: "application/sql;charset=utf-8",
    sh: "application/x-sh;charset=utf-8",
    gradle: "text/plain;charset=utf-8",
    java: "text/x-java-source;charset=utf-8",
    kt: "text/x-kotlin;charset=utf-8",
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    zip: "application/zip",
    png: "image/png",
    mp4: "video/mp4",
    webm: "video/webm"
  };
  return map[ext] || "text/plain;charset=utf-8";
}
function guessLangFromExt(filename, fallback = "text") {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    html: "html",
    css: "css",
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    json: "json",
    md: "markdown",
    sql: "sql",
    sh: "bash",
    csv: "csv",
    xml: "xml",
    gradle: "groovy",
    kt: "kotlin",
    java: "java"
  };
  return map[ext] || fallback;
}
async function persistWorkspaceRecord(params) {
  const safeName = sanitizeFilename(params.filename);
  const safeProj = sanitizeProjectName(params.projectName);
  return insertStoredWorkspaceFile({
    userId: params.userId,
    conversationId: params.conversationId,
    projectName: safeProj,
    filename: safeName,
    mimeType: params.mimeType,
    language: params.language,
    content: params.content,
    isBinary: params.isBinary,
    sizeBytes: params.sizeBytes
  });
}
function composeToolSignal(parentSignal, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error(`Timeout ap\xF3s ${Math.round(timeoutMs / 1e3)}s`)), timeoutMs);
  const onAbort = () => ctrl.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) ctrl.abort(parentSignal.reason);
    else parentSignal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onAbort);
    }
  };
}
async function runRealWebSearch(query, parentSignal) {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    throw new Error("Consulta de pesquisa vazia.");
  }
  if (parentSignal?.aborted) {
    const err = new Error("Pesquisa cancelada.");
    err.name = "AbortError";
    throw err;
  }
  if (process.env.GEMINI_API_KEY?.trim()) {
    const gSig = composeToolSignal(parentSignal, 18e3);
    try {
      const response = await ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `Pesquise informa\xE7\xF5es atualizadas e verific\xE1veis sobre: "${cleanQuery}". Retorne um resumo factual objetivo em portugu\xEAs brasileiro com dados concretos e datas quando aplic\xE1vel.`,
        config: {
          abortSignal: gSig.signal,
          tools: [{ googleSearch: {} }]
        }
      });
      const sources2 = extractGroundingSources(
        response.candidates?.[0]?.groundingMetadata?.groundingChunks
      );
      const text2 = (response.text || "").trim();
      if (text2 || sources2.length > 0) {
        return {
          summary: text2 || "Resultados encontrados nas fontes pesquisadas.",
          sources: sources2
        };
      }
    } catch (err) {
      if (parentSignal?.aborted) throw err;
      console.warn(
        "Busca Google via Gemini indispon\xEDvel no momento, tentando busca HTTP p\xFAblica:",
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      gSig.cleanup();
    }
  }
  const sources = [];
  const snippets = [];
  const ddgSig = composeToolSignal(parentSignal, 7e3);
  try {
    const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(cleanQuery)}`;
    const res = await fetch(ddgUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KashIA/1.0)",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8"
      },
      signal: ddgSig.signal
    });
    if (res.ok) {
      const html = await res.text();
      const $ = cheerio.load(html);
      $(".result").each((_, el) => {
        if (sources.length >= 6) return;
        const link = $(el).find("a.result__a");
        const title = link.text().trim();
        let href = link.attr("href") || "";
        if (href.includes("uddg=")) {
          try {
            const parsed = new URL(href, "https://duckduckgo.com");
            href = parsed.searchParams.get("uddg") || href;
          } catch {
          }
        }
        const snippet = $(el).find(".result__snippet").text().trim();
        if (title && /^https?:\/\//i.test(href)) {
          sources.push({ title, uri: href });
          if (snippet) snippets.push(`- **${title}**: ${snippet}`);
        }
      });
    }
  } catch (err) {
    if (parentSignal?.aborted) throw err;
  } finally {
    ddgSig.cleanup();
  }
  if (sources.length === 0) {
    const wikiSig = composeToolSignal(parentSignal, 6e3);
    try {
      const wikiUrl = `https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        cleanQuery
      )}&format=json&srlimit=5`;
      const res = await fetch(wikiUrl, { signal: wikiSig.signal });
      if (res.ok) {
        const json = await res.json();
        for (const item of json.query?.search || []) {
          const cleanSnippet = item.snippet.replace(/<[^>]+>/g, "");
          const uri = `https://pt.wikipedia.org/wiki/${encodeURIComponent(
            item.title.replace(/\s+/g, "_")
          )}`;
          sources.push({ title: `${item.title} \u2014 Wikip\xE9dia`, uri });
          snippets.push(`- **${item.title}**: ${cleanSnippet}`);
        }
      }
    } catch (err) {
      if (parentSignal?.aborted) throw err;
    } finally {
      wikiSig.cleanup();
    }
  }
  if (sources.length === 0) {
    throw new Error(
      "N\xE3o foi poss\xEDvel consultar fontes externas da web neste momento. Tente novamente em instantes."
    );
  }
  return {
    summary: snippets.join("\n") || "Fontes encontradas na web.",
    sources
  };
}
async function runReadWebpage(rawUrl, parentSignal) {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const pageSig = composeToolSignal(parentSignal, 9e3);
  let res;
  try {
    res = await fetch(safeUrl.toString(), {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KashIA-WebReader/1.0)",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8"
      },
      redirect: "follow",
      signal: pageSig.signal
    });
  } finally {
    pageSig.cleanup();
  }
  if (!res.ok) {
    throw new Error(`A p\xE1gina retornou HTTP ${res.status}.`);
  }
  const finalUrl = res.url || safeUrl.toString();
  await assertSafePublicUrl(finalUrl);
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const rawBody = await res.text();
  if (!contentType.includes("html")) {
    return {
      url: finalUrl,
      title: finalUrl,
      textContent: rawBody.slice(0, 14e3),
      links: []
    };
  }
  const $ = cheerio.load(rawBody);
  $("script, style, noscript, svg, iframe").remove();
  const title = $("title").first().text().trim() || finalUrl;
  const mainEl = $('main, article, [role="main"]').first();
  const rawText = (mainEl.length ? mainEl.text() : $("body").text()).replace(/\s+/g, " ").trim();
  const links = [];
  const seen = /* @__PURE__ */ new Set();
  $("a[href]").each((_, el) => {
    if (links.length >= 12) return;
    const href = $(el).attr("href");
    const label = $(el).text().replace(/\s+/g, " ").trim();
    if (!href || !label) return;
    try {
      const abs = new URL(href, finalUrl).toString();
      if (/^https?:\/\//i.test(abs) && !seen.has(abs)) {
        seen.add(abs);
        links.push({ text: label.slice(0, 80), url: abs });
      }
    } catch {
    }
  });
  return {
    url: finalUrl,
    title,
    textContent: rawText.slice(0, 14e3),
    links
  };
}
var freeImageSpaceCooldown = /* @__PURE__ */ new Map();
function resolveImageDimensions(aspectRatio, highRes) {
  if (highRes) {
    switch (aspectRatio) {
      case "16:9":
        return { width: 1344, height: 768 };
      case "9:16":
        return { width: 768, height: 1344 };
      case "4:3":
        return { width: 1152, height: 896 };
      case "3:4":
        return { width: 896, height: 1152 };
      default:
        return { width: 1024, height: 1024 };
    }
  }
  switch (aspectRatio) {
    case "16:9":
      return { width: 1024, height: 576 };
    case "9:16":
      return { width: 576, height: 1024 };
    case "4:3":
      return { width: 896, height: 704 };
    case "3:4":
      return { width: 704, height: 896 };
    default:
      return { width: 768, height: 768 };
  }
}
async function translateVisualPromptToEnglish(prompt, mode = "image") {
  const clean = prompt.trim();
  if (!clean) {
    return mode === "video" ? "cinematic smooth camera motion in high definition" : "clean modern editorial visual composition in ultra high definition";
  }
  const looksPortuguese = /[áàâãéêíóôõúç]/i.test(clean) || /\b(um|uma|uns|umas|com|para|sobre|na|no|nas|nos|de|do|da|dos|das|vídeo|video|imagem|foto|crie|gere|faça|cena|pessoa|mulher|homem|carro|moto|cidade|praia|cachorro|gato|voando|correndo|andando|pôr do sol|logotipo|desenho|estilo|vermelho|azul|preto|branco)\b/i.test(
    clean
  );
  if (!looksPortuguese) return clean;
  const taskDesc = mode === "video" ? `Translate and expand into one concise, vivid English video generation prompt describing visual subject, setting, lighting, and camera motion (no quotes, no explanations, max 45 words): "${clean}"` : `Translate into one concise, vivid English image generation prompt preserving all subjects, colors, style, lighting and composition details (no quotes, no explanations, max 60 words): "${clean}"`;
  if (process.env.GEMINI_API_KEY?.trim()) {
    try {
      const resp = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: taskDesc
      });
      const out = (resp.text || "").trim().replace(/^["']|["']$/g, "");
      if (out && out.length >= 6) return out.slice(0, 380);
    } catch {
    }
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY.trim()}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "llama-3.1-8b-instant",
          messages: [{ role: "user", content: taskDesc }],
          temperature: 0.25,
          max_tokens: 110
        }),
        signal: AbortSignal.timeout(6e3)
      });
      if (res.ok) {
        const json = await res.json();
        const out = (json.choices?.[0]?.message?.content || "").trim().replace(/^["']|["']$/g, "");
        if (out && out.length >= 6) return out.slice(0, 380);
      }
    } catch {
    }
  }
  return clean;
}
async function callGradioImageSpace(params) {
  const now = Date.now();
  const blockedUntil = freeImageSpaceCooldown.get(params.baseUrl) || 0;
  if (blockedUntil > now) {
    throw new Error(`${params.modelLabel} em pausa tempor\xE1ria`);
  }
  const submitRes = await fetch(`${params.baseUrl}/gradio_api/call${params.endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: params.data }),
    signal: AbortSignal.timeout(12e3)
  });
  if (!submitRes.ok) {
    if (submitRes.status === 429 || submitRes.status === 503) {
      freeImageSpaceCooldown.set(params.baseUrl, now + 9e4);
    }
    throw new Error(`${params.modelLabel} indispon\xEDvel (${submitRes.status})`);
  }
  const submitJson = await submitRes.json();
  if (!submitJson.event_id) {
    throw new Error(`${params.modelLabel} sem event_id`);
  }
  const sseRes = await fetch(
    `${params.baseUrl}/gradio_api/call${params.endpoint}/${submitJson.event_id}`,
    { signal: AbortSignal.timeout(38e3) }
  );
  if (!sseRes.ok) {
    throw new Error(`${params.modelLabel} erro SSE (${sseRes.status})`);
  }
  const sseText = await sseRes.text();
  if (!sseText.includes("event: complete")) {
    if (/quota|zerogpu|too many/i.test(sseText) || sseText.includes("event: error")) {
      freeImageSpaceCooldown.set(params.baseUrl, now + 9e4);
    }
    throw new Error(`${params.modelLabel} n\xE3o retornou imagem`);
  }
  const afterComplete = sseText.split("event: complete")[1] || "";
  const dataLine = afterComplete.split("\n").find((l) => l.startsWith("data:"));
  if (!dataLine) throw new Error(`${params.modelLabel} payload inv\xE1lido`);
  const parsed = JSON.parse(dataLine.slice(5).trim());
  const first = parsed[0];
  let imageUrl = "";
  if (Array.isArray(first)) {
    imageUrl = first[0]?.image?.url || first[0]?.url || "";
  } else if (first && typeof first === "object") {
    imageUrl = first.url || (first.path ? `${params.baseUrl}/gradio_api/file=${first.path}` : "");
  }
  if (!imageUrl) {
    throw new Error(`${params.modelLabel} sem URL de imagem`);
  }
  const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(15e3) });
  if (!imgRes.ok) throw new Error(`${params.modelLabel} falha ao baixar imagem`);
  const ct = (imgRes.headers.get("content-type") || "image/webp").split(";")[0].trim();
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (buf.byteLength < 1024) {
    throw new Error(`${params.modelLabel} imagem vazia`);
  }
  const finalMime = ct.startsWith("image/") ? ct : "image/webp";
  return {
    dataUrl: `data:${finalMime};base64,${buf.toString("base64")}`,
    modelUsed: params.modelLabel
  };
}
async function generateUniversalImage(params) {
  const styleInstructionsPt = {
    logo: "Crie um logotipo vetorial limpo, profissional, minimalista, com formas geom\xE9tricas equilibradas e alto contraste sobre fundo limpo.",
    ilustracao: "Crie uma ilustra\xE7\xE3o digital art\xEDstica rica em detalhes, composi\xE7\xE3o harmoniosa, tra\xE7os refinados e acabamento editorial.",
    realista: "Crie uma fotografia fotorrealista de alta defini\xE7\xE3o, ilumina\xE7\xE3o natural cinematogr\xE1fica, texturas n\xEDtidas e profundidade de campo realista.",
    banner: "Crie um banner/arte visual promocional moderno com enquadramento amplo, hierarquia visual clara e acabamento profissional.",
    "3d": "Crie uma renderiza\xE7\xE3o 3D estilizada de alt\xEDssima qualidade, ilumina\xE7\xE3o global de est\xFAdio, materiais PBR realistas e acabamento octane render.",
    cinematografico: "Crie uma cena cinematogr\xE1fica anam\xF3rfica com ilumina\xE7\xE3o dram\xE1tica, color grading de cinema, atmosfera imersiva e ultra nitidez.",
    remover_fundo: "Edite a imagem enviada isolando perfeitamente o objeto ou pessoa principal e removendo completamente o fundo, deixando fundo branco puro limpo e uniforme sem artefatos.",
    variacao: "Crie uma varia\xE7\xE3o criativa da imagem enviada preservando a identidade visual, composi\xE7\xE3o central e assunto principal, mas explorando nova ilumina\xE7\xE3o ou estilo refinado."
  };
  const styleEnhancersEn = {
    logo: "minimalist modern vector logo design, clean geometric emblem, sharp edges, centered on pure solid background, studio brand identity",
    ilustracao: "detailed digital illustration, editorial art direction, vibrant balanced color palette, clean composition, crisp linework",
    realista: "ultra-realistic editorial photography, shot on 35mm f/1.8 lens, natural volumetric lighting, authentic textures, sharp focus",
    banner: "modern sleek promotional hero graphic composition, clean negative space, high-contrast studio lighting, crisp visual hierarchy",
    "3d": "high-end 3D studio render, physically based rendering materials, soft rim lighting, clean depth of field, octane quality",
    cinematografico: "cinematic anamorphic still frame, dramatic moody lighting, rich film color grading, atmospheric depth, ultra sharp",
    remover_fundo: "isolated subject on pure clean solid white background, studio product cutout, zero background clutter",
    variacao: "refined creative visual variation, cohesive composition, enhanced studio lighting and polished details"
  };
  const allowedRatios = ["1:1", "3:4", "4:3", "9:16", "16:9"];
  const safeRatio = allowedRatios.includes(params.aspectRatio || "") ? params.aspectRatio : "1:1";
  const parts = [];
  const styleKey = (params.style || "padrao").toLowerCase();
  const hasImageAttachments = Boolean(
    params.attachments?.some((a) => a.dataBase64 && a.mimeType?.startsWith("image/"))
  );
  const shouldIncludeRef = hasImageAttachments && (params.useUploadedImage || styleKey === "remover_fundo" || styleKey === "variacao");
  if (shouldIncludeRef && params.attachments?.length) {
    for (const att of params.attachments) {
      if (att.dataBase64 && att.mimeType.startsWith("image/")) {
        parts.push({
          inlineData: { data: att.dataBase64, mimeType: att.mimeType }
        });
      }
    }
  }
  const finalPrompt = [styleInstructionsPt[styleKey] || "", params.prompt.trim()].filter(Boolean).join("\n");
  parts.push({ text: finalPrompt || "Crie uma arte visual moderna e expressiva." });
  const requestedModel = (params.model || "auto").toLowerCase();
  let lastError;
  const tryGeminiEngine = async () => {
    if (!process.env.GEMINI_API_KEY?.trim()) return null;
    const candidateGeminiModels = params.quality === "alta" || requestedModel === "gemini-imagen" ? ["gemini-nano-banana-2.1", "gemini-3.1-flash-lite-image"] : ["gemini-3.1-flash-lite-image", "gemini-nano-banana-2.1"];
    for (const modelName of candidateGeminiModels) {
      try {
        const response = await withRetry(
          () => ai.models.generateContent({
            model: modelName,
            contents: { parts },
            config: {
              imageConfig: {
                aspectRatio: safeRatio,
                ...modelName === "gemini-nano-banana-2.1" && params.quality === "alta" ? { imageSize: "2K" } : {}
              }
            }
          })
        );
        const images = [];
        let caption = "";
        for (const part of response.candidates?.[0]?.content?.parts ?? []) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType ?? "image/png";
            images.push(`data:${mime};base64,${part.inlineData.data}`);
          } else if (part.text) {
            caption += part.text;
          }
        }
        if (images.length > 0) {
          return { images, caption: caption.trim(), modelUsed: modelName };
        }
      } catch (err) {
        lastError = err;
      }
    }
    return null;
  };
  if (shouldIncludeRef || requestedModel === "gemini-imagen" || requestedModel === "auto") {
    const gem = await tryGeminiEngine();
    if (gem) return gem;
  }
  const translatedBase = await translateVisualPromptToEnglish(params.prompt.trim(), "image");
  const styleSuffix = styleEnhancersEn[styleKey] || "high detail, balanced studio lighting, sharp focus";
  const qualitySuffix = params.quality === "alta" ? ", masterpiece, ultra high resolution, crisp detail" : "";
  const englishPrompt = `${translatedBase}, ${styleSuffix}${qualitySuffix}`.slice(0, 600);
  const dims = resolveImageDimensions(safeRatio, params.quality === "alta");
  const randomSeed = Math.floor(Math.random() * 999999) + 1;
  const tryOpenAIAndHF = async () => {
    if (process.env.OPENAI_API_KEY?.trim() && parts.length === 1) {
      try {
        const openaiSize = safeRatio === "16:9" || safeRatio === "4:3" ? "1536x1024" : safeRatio === "9:16" || safeRatio === "3:4" ? "1024x1536" : "1024x1024";
        const oaRes = await fetch("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "gpt-image-1",
            prompt: englishPrompt,
            size: openaiSize,
            n: 1
          }),
          signal: AbortSignal.timeout(35e3)
        });
        if (oaRes.ok) {
          const oaJson = await oaRes.json();
          const first = oaJson.data?.[0];
          if (first?.b64_json) {
            return {
              images: [`data:image/png;base64,${first.b64_json}`],
              caption: "",
              modelUsed: "gpt-image-1"
            };
          }
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (process.env.HF_TOKEN?.trim()) {
      try {
        const hfRes = await fetch(
          "https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-schnell",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${process.env.HF_TOKEN.trim()}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ inputs: englishPrompt }),
            signal: AbortSignal.timeout(3e4)
          }
        );
        if (hfRes.ok) {
          const ct = (hfRes.headers.get("content-type") || "image/jpeg").split(";")[0];
          if (ct.startsWith("image/")) {
            const buf = Buffer.from(await hfRes.arrayBuffer());
            if (buf.byteLength > 1024) {
              return {
                images: [`data:${ct};base64,${buf.toString("base64")}`],
                caption: "",
                modelUsed: "flux.1-schnell-hf"
              };
            }
          }
        }
      } catch (err) {
        lastError = err;
      }
    }
    return null;
  };
  if (requestedModel !== "sd-3.5") {
    const directRes = await tryOpenAIAndHF();
    if (directRes) return directRes;
  }
  const fluxCandidates = [
    {
      baseUrl: "https://evalstate-flux1-schnell.hf.space",
      endpoint: "/infer",
      data: [englishPrompt, randomSeed, false, dims.width, dims.height, 4],
      modelLabel: "flux.1-schnell-free"
    },
    {
      baseUrl: "https://black-forest-labs-flux-1-schnell.hf.space",
      endpoint: "/infer",
      data: [englishPrompt, randomSeed, false, dims.width, dims.height, 4],
      modelLabel: "bfl-flux.1-schnell-free"
    }
  ];
  const sd35Candidate = {
    baseUrl: "https://stabilityai-stable-diffusion-3-5-large.hf.space",
    endpoint: "/infer",
    data: [
      englishPrompt,
      "blurry, low quality, distorted anatomy, watermark, ugly text artifacts",
      randomSeed,
      false,
      dims.width,
      dims.height,
      4.5,
      24
    ],
    modelLabel: "sd-3.5-large-free"
  };
  const orderedSpaces = requestedModel === "sd-3.5" ? [sd35Candidate, ...fluxCandidates] : [...fluxCandidates, sd35Candidate];
  for (const space of orderedSpaces) {
    try {
      const result = await callGradioImageSpace(space);
      return {
        images: [result.dataUrl],
        caption: "",
        modelUsed: result.modelUsed
      };
    } catch (err) {
      lastError = err;
    }
  }
  if (!shouldIncludeRef && requestedModel !== "gemini-imagen" && requestedModel !== "auto") {
    const gem = await tryGeminiEngine();
    if (gem) return gem;
  }
  throw lastError instanceof Error ? lastError : new Error("N\xE3o foi poss\xEDvel gerar a imagem com os provedores visuais ativos.");
}
async function translateVideoPromptToEnglish(prompt) {
  return translateVisualPromptToEnglish(prompt, "video");
}
function resolveVideoDimensions(aspectRatio) {
  if (aspectRatio === "9:16") {
    return { ltxWidth: 384, ltxHeight: 672, wanWidth: 512, wanHeight: 896 };
  }
  if (aspectRatio === "1:1") {
    return { ltxWidth: 512, ltxHeight: 512, wanWidth: 512, wanHeight: 512 };
  }
  return { ltxWidth: 704, ltxHeight: 384, wanWidth: 896, wanHeight: 512 };
}
function extractGradioVideoUrl(payload, host) {
  const visit = (node) => {
    if (!node) return null;
    if (typeof node === "string") {
      if (/\.(mp4|webm|mov)(\?|$)/i.test(node) || node.includes("/gradio_api/file=")) {
        return node.startsWith("/") ? `${host}${node}` : node;
      }
      return null;
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = visit(item);
        if (found) return found;
      }
      return null;
    }
    if (typeof node === "object") {
      const rec = node;
      if (rec.video && typeof rec.video === "object") {
        const vRec = rec.video;
        if (typeof vRec.url === "string" && vRec.url) {
          return vRec.url.startsWith("/") ? `${host}${vRec.url}` : vRec.url;
        }
        if (typeof vRec.path === "string" && vRec.path) {
          return `${host}/gradio_api/file=${vRec.path}`;
        }
      }
      if (typeof rec.url === "string" && rec.url) {
        if (/\.(mp4|webm|mov)(\?|$)/i.test(rec.url) || rec.url.includes("/gradio_api/file=") || String(rec.mime_type || "").startsWith("video/")) {
          return rec.url.startsWith("/") ? `${host}${rec.url}` : rec.url;
        }
      }
      if (typeof rec.path === "string" && /\.(mp4|webm|mov)$/i.test(rec.path)) {
        return `${host}/gradio_api/file=${rec.path}`;
      }
      for (const val of Object.values(rec)) {
        const found = visit(val);
        if (found) return found;
      }
    }
    return null;
  };
  return visit(payload);
}
async function uploadImageToGradioSpace(host, imageBuffer, filename, mimeType) {
  const form = new FormData();
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "frame.png";
  const blob = new Blob([new Uint8Array(imageBuffer)], {
    type: mimeType || "image/png"
  });
  form.append("files", blob, safeName);
  const uploadRes = await fetch(`${host}/gradio_api/upload`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(2e4)
  });
  if (!uploadRes.ok) {
    throw new Error(`Upload para ${host} retornou HTTP ${uploadRes.status}`);
  }
  const uploaded = await uploadRes.json();
  const firstPath = Array.isArray(uploaded) && typeof uploaded[0] === "string" ? uploaded[0] : "";
  if (!firstPath) {
    throw new Error(`Resposta inesperada no upload para ${host}`);
  }
  return {
    path: firstPath,
    meta: { _type: "gradio.FileData" }
  };
}
async function callGradioVideoSpace(params) {
  const { host, endpointPath, data, timeoutMs = 7e4 } = params;
  const submitRes = await fetch(`${host}/gradio_api/call/${endpointPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(15e3)
  });
  if (!submitRes.ok) {
    throw new Error(`Gradio ${endpointPath} HTTP ${submitRes.status}`);
  }
  const submitJson = await submitRes.json();
  if (!submitJson.event_id) {
    throw new Error(`Gradio ${endpointPath} n\xE3o retornou event_id.`);
  }
  const sseRes = await fetch(
    `${host}/gradio_api/call/${endpointPath}/${encodeURIComponent(submitJson.event_id)}`,
    {
      method: "GET",
      signal: AbortSignal.timeout(timeoutMs)
    }
  );
  if (!sseRes.ok) {
    throw new Error(`Gradio SSE HTTP ${sseRes.status}`);
  }
  const rawText = await sseRes.text();
  const blocks = rawText.split(/\r?\n\r?\n/);
  let completedData = null;
  let streamErrMsg = null;
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let eventName = "";
    const dataLines = [];
    for (const line of lines) {
      if (line.startsWith("event:")) eventName = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
    }
    const payloadStr = dataLines.join("\n");
    if (eventName === "error") {
      streamErrMsg = payloadStr || "Erro interno do gerador gratuito de v\xEDdeo.";
    } else if (eventName === "complete" && payloadStr) {
      try {
        completedData = JSON.parse(payloadStr);
      } catch {
        completedData = payloadStr;
      }
    }
  }
  if (streamErrMsg && !completedData) {
    throw new Error(streamErrMsg);
  }
  const videoUrl = extractGradioVideoUrl(completedData, host);
  if (!videoUrl) {
    throw new Error(`Nenhum arquivo MP4 retornado por ${host}.`);
  }
  const vidRes = await fetch(videoUrl, {
    method: "GET",
    signal: AbortSignal.timeout(25e3)
  });
  if (!vidRes.ok) {
    throw new Error(`Falha ao baixar v\xEDdeo MP4 (${vidRes.status}).`);
  }
  const arrayBuf = await vidRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuf);
  if (buffer.byteLength < 4096) {
    throw new Error("Arquivo de v\xEDdeo retornado est\xE1 vazio ou inv\xE1lido.");
  }
  const ct = (vidRes.headers.get("content-type") || "").toLowerCase();
  return {
    buffer,
    mimeType: ct.includes("webm") ? "video/webm" : "video/mp4"
  };
}
async function generateFreeKeyframeImage(params) {
  const attachedImg = params.attachments?.find(
    (a) => a.dataBase64 && a.mimeType?.startsWith("image/")
  );
  if (attachedImg?.dataBase64) {
    return {
      buffer: Buffer.from(attachedImg.dataBase64, "base64"),
      mimeType: attachedImg.mimeType || "image/png",
      filename: attachedImg.name || "reference.png"
    };
  }
  const ratio = params.width > params.height ? "16:9" : params.height > params.width ? "9:16" : "1:1";
  const imgRes = await generateUniversalImage({
    prompt: params.englishPrompt,
    aspectRatio: ratio,
    quality: "padrao"
  });
  const first = imgRes.images[0];
  if (first && first.includes(",")) {
    const [header, b64] = first.split(",");
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch?.[1] || "image/png";
    const ext = mime.includes("webp") ? "webp" : mime.includes("jpeg") ? "jpg" : "png";
    return {
      buffer: Buffer.from(b64, "base64"),
      mimeType: mime,
      filename: `keyframe.${ext}`
    };
  }
  throw new Error("N\xE3o foi poss\xEDvel criar o quadro inicial para anima\xE7\xE3o do v\xEDdeo.");
}
var CAPCUT_FONT_PATH = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf";
function resolveCapCutColorFilter(filter) {
  switch ((filter || "original").toLowerCase()) {
    case "cinematografico":
      return "eq=contrast=1.10:brightness=-0.02:saturation=1.12,colorbalance=rs=-0.03:bs=0.05";
    case "vibrante":
      return "eq=contrast=1.10:saturation=1.35:brightness=0.02";
    case "pb":
      return "hue=s=0,eq=contrast=1.18";
    case "neon":
      return "eq=contrast=1.18:saturation=1.42,colorbalance=bs=0.08:rs=0.05";
    default:
      return "";
  }
}
function escapeFfmpegDrawtext(raw) {
  const cleaned = raw.replace(/[^\u0020-\u00FF\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 72);
  if (!cleaned) return "";
  let wrapped = cleaned;
  if (cleaned.length > 34 && !cleaned.includes("\n")) {
    const mid = cleaned.lastIndexOf(" ", 34);
    const splitAt = mid > 12 ? mid : 34;
    wrapped = `${cleaned.slice(0, splitAt).trim()}
${cleaned.slice(splitAt).trim()}`;
  }
  return wrapped.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019").replace(/%/g, "\\%").replace(/\n/g, "\\n");
}
function buildCapCutDrawtextFilter(captionText) {
  if (!captionText?.trim() || !fs.existsSync(CAPCUT_FONT_PATH)) return "";
  const escaped = escapeFfmpegDrawtext(captionText);
  if (!escaped) return "";
  return `drawtext=fontfile='${CAPCUT_FONT_PATH}':text='${escaped}':fontcolor=white:fontsize=34:borderw=3:bordercolor=black@0.85:box=1:boxcolor=black@0.55:boxborderw=14:line_spacing=6:x=(w-text_w)/2:y=h*0.77`;
}
function buildSrtCaption(captionText, durationSec) {
  const clean = captionText.trim();
  if (!clean) return "";
  const endSec = Math.max(1, durationSec);
  const mins = String(Math.floor(endSec / 60)).padStart(2, "0");
  const secs = String(Math.floor(endSec % 60)).padStart(2, "0");
  return `1
00:00:00,000 --> 00:${mins}:${secs},000
${clean}
`;
}
async function probeMediaFile(filePath) {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", filePath],
      { timeout: 1e4 }
    );
    const parsed = JSON.parse(stdout);
    const duration = Number(parsed.format?.duration || 0) || 4;
    const hasAudio = Boolean(parsed.streams?.some((s) => s.codec_type === "audio"));
    return { duration, hasAudio };
  } catch {
    return { duration: 4, hasAudio: false };
  }
}
async function processVideoWithFfmpegCapCut(params) {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "kash-capcut-"));
  try {
    const targetW = params.aspectRatio === "9:16" ? 720 : params.aspectRatio === "1:1" ? 720 : 1280;
    const targetH = params.aspectRatio === "9:16" ? 1280 : params.aspectRatio === "1:1" ? 720 : 720;
    const speed = Math.min(1.5, Math.max(0.75, Number(params.speed || 1)));
    const colorFilter = resolveCapCutColorFilter(params.filter);
    const captionFilter = buildCapCutDrawtextFilter(params.captionText);
    const outPath = path.join(tmpDir, "capcut_output.mp4");
    const attachedVid = !params.inputVideoBuffer ? params.attachments?.find(
      (a) => a.dataBase64 && (a.mimeType?.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(a.name || ""))
    ) : void 0;
    const sourceVideoBuf = params.inputVideoBuffer || (attachedVid?.dataBase64 ? Buffer.from(attachedVid.dataBase64, "base64") : void 0);
    if (sourceVideoBuf && sourceVideoBuf.byteLength > 1024) {
      const ext = (params.inputVideoMimeType || attachedVid?.mimeType || "").includes("webm") ? "webm" : "mp4";
      const inPath = path.join(tmpDir, `input.${ext}`);
      await fsp.writeFile(inPath, sourceVideoBuf);
      const probed = await probeMediaFile(inPath);
      const vfParts = [
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=increase`,
        `crop=${targetW}:${targetH}`,
        "setsar=1",
        "fps=30"
      ];
      if (Math.abs(speed - 1) > 0.02) {
        vfParts.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
      }
      if (colorFilter) vfParts.push(colorFilter);
      if (captionFilter) vfParts.push(captionFilter);
      vfParts.push("format=yuv420p");
      const ffmpegArgs = ["-y", "-i", inPath, "-vf", vfParts.join(",")];
      const maxTrim = Math.min(30, Math.max(2, probed.duration / speed));
      ffmpegArgs.push("-t", maxTrim.toFixed(2));
      if (probed.hasAudio) {
        if (Math.abs(speed - 1) > 0.02) {
          ffmpegArgs.push("-af", `atempo=${speed.toFixed(2)}`);
        }
        ffmpegArgs.push("-c:a", "aac", "-b:a", "128k");
      } else {
        ffmpegArgs.push("-an");
      }
      ffmpegArgs.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", outPath);
      await execFileAsync("ffmpeg", ffmpegArgs, { timeout: 6e4 });
      const outBuf2 = await fsp.readFile(outPath);
      return {
        videoBuffer: outBuf2,
        mimeType: "video/mp4",
        filename: `capcut_kash_${Date.now().toString().slice(-6)}.mp4`,
        durationSeconds: Math.max(2, Math.round(maxTrim)),
        aspectRatio: params.aspectRatio,
        modelUsed: "capcut-studio/ffmpeg-editor"
      };
    }
    const attachedImages = (params.attachments || []).filter(
      (a) => a.dataBase64 && a.mimeType?.startsWith("image/")
    );
    const frameBuffers = [];
    if (attachedImages.length > 0 && params.useUploadedImage !== false) {
      for (const att of attachedImages.slice(0, 4)) {
        const ext = att.mimeType.includes("webp") ? "webp" : att.mimeType.includes("jpeg") || att.mimeType.includes("jpg") ? "jpg" : "png";
        frameBuffers.push({ buffer: Buffer.from(att.dataBase64, "base64"), ext });
      }
    } else {
      try {
        const kf = await generateFreeKeyframeImage({
          englishPrompt: params.prompt,
          width: targetW,
          height: targetH,
          attachments: params.attachments
        });
        const ext = kf.mimeType.includes("webp") ? "webp" : kf.mimeType.includes("jpeg") ? "jpg" : "png";
        frameBuffers.push({ buffer: kf.buffer, ext });
      } catch {
        const fallbackPng = path.join(tmpDir, "studio_backdrop.png");
        const paletteMap = {
          cinematografico: ["0x090d16", "0x1e293b", "0x0f766e"],
          vibrante: ["0x1e1b4b", "0x7c3aed", "0xdb2777"],
          pb: ["0x09090b", "0x27272a", "0x52525b"],
          neon: ["0x050816", "0x06b6d4", "0x9333ea"],
          original: ["0x0b1120", "0x1d4ed8", "0x4f46e5"]
        };
        const [c0, c1, c2] = paletteMap[(params.filter || "original").toLowerCase()] || paletteMap.original;
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-f",
            "lavfi",
            "-i",
            `gradients=s=${targetW}x${targetH}:n=3:c0=${c0}:c1=${c1}:c2=${c2}:speed=0.05,vignette=angle=PI/4`,
            "-frames:v",
            "1",
            fallbackPng
          ],
          { timeout: 15e3 }
        );
        const buf = await fsp.readFile(fallbackPng);
        frameBuffers.push({ buffer: buf, ext: "png" });
      }
    }
    const totalDuration = Math.min(8, Math.max(2, Math.round((params.durationSeconds || 3) / speed)));
    if (frameBuffers.length === 1) {
      const inImgPath = path.join(tmpDir, `frame0.${frameBuffers[0].ext}`);
      await fsp.writeFile(inImgPath, frameBuffers[0].buffer);
      const totalFrames = Math.max(45, Math.round(totalDuration * 30));
      const fadeOutStart = Math.max(0.5, totalDuration - 0.35).toFixed(2);
      const vfParts = [
        `scale=${targetW * 2}:${targetH * 2}:force_original_aspect_ratio=increase`,
        `crop=${targetW * 2}:${targetH * 2}`,
        "setsar=1",
        `zoompan=z='min(zoom+0.0018,1.18)':d=${totalFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}:fps=30`
      ];
      if (colorFilter) vfParts.push(colorFilter);
      if (captionFilter) vfParts.push(captionFilter);
      vfParts.push(`fade=t=in:st=0:d=0.35,fade=t=out:st=${fadeOutStart}:d=0.35`, "format=yuv420p");
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-loop",
          "1",
          "-i",
          inImgPath,
          "-vf",
          vfParts.join(","),
          "-t",
          String(totalDuration),
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "22",
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "+faststart",
          "-an",
          outPath
        ],
        { timeout: 6e4 }
      );
    } else {
      const perClip = Math.max(1.5, Number((totalDuration / frameBuffers.length).toFixed(2)));
      const clipFrames = Math.max(30, Math.round(perClip * 30));
      const clipPaths = [];
      for (let i = 0; i < frameBuffers.length; i++) {
        const imgPath = path.join(tmpDir, `img_${i}.${frameBuffers[i].ext}`);
        const segPath = path.join(tmpDir, `seg_${i}.mp4`);
        await fsp.writeFile(imgPath, frameBuffers[i].buffer);
        const zoomExpr = i % 2 === 0 ? "min(zoom+0.0018,1.15)" : "if(lte(zoom,1.0),1.15,max(1.0,zoom-0.0016))";
        const segVf = [
          `scale=${targetW * 2}:${targetH * 2}:force_original_aspect_ratio=increase`,
          `crop=${targetW * 2}:${targetH * 2}`,
          "setsar=1",
          `zoompan=z='${zoomExpr}':d=${clipFrames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${targetW}x${targetH}:fps=30`,
          ...colorFilter ? [colorFilter] : [],
          "format=yuv420p"
        ].join(",");
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-loop",
            "1",
            "-i",
            imgPath,
            "-vf",
            segVf,
            "-t",
            String(perClip),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-an",
            segPath
          ],
          { timeout: 45e3 }
        );
        clipPaths.push(segPath);
      }
      const listFile = path.join(tmpDir, "concat.txt");
      await fsp.writeFile(listFile, clipPaths.map((p) => `file '${p}'`).join("\n"), "utf8");
      const finalVf = [
        ...captionFilter ? [captionFilter] : [],
        "format=yuv420p"
      ];
      const args = ["-y", "-f", "concat", "-safe", "0", "-i", listFile];
      if (finalVf.length > 1 || captionFilter) {
        args.push("-vf", finalVf.join(","));
        args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "22");
      } else {
        args.push("-c", "copy");
      }
      args.push("-movflags", "+faststart", "-an", outPath);
      await execFileAsync("ffmpeg", args, { timeout: 6e4 });
    }
    const outBuf = await fsp.readFile(outPath);
    return {
      videoBuffer: outBuf,
      mimeType: "video/mp4",
      filename: `capcut_kash_${Date.now().toString().slice(-6)}.mp4`,
      durationSeconds: totalDuration,
      aspectRatio: params.aspectRatio,
      modelUsed: "capcut-studio/ffmpeg-motion"
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => void 0);
  }
}
async function generateUniversalVideo(params) {
  const allowedRatios = ["16:9", "9:16", "1:1"];
  const safeRatio = allowedRatios.includes(params.aspectRatio || "") ? params.aspectRatio : "16:9";
  const duration = Math.min(5, Math.max(2, Math.round(params.durationSeconds || 3)));
  const dims = resolveVideoDimensions(safeRatio);
  const selectedModel = (params.model || "auto").toLowerCase();
  const safeFilter = (params.filter || "original").toLowerCase();
  const safeSpeed = Math.min(1.5, Math.max(0.75, Number(params.speed || 1)));
  const cleanCaption = (params.captionText || "").trim();
  const hasAttachedVideo = Boolean(
    params.attachments?.some(
      (a) => a.dataBase64 && (a.mimeType?.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(a.name || ""))
    )
  );
  const hasMultipleImages = (params.attachments || []).filter((a) => a.dataBase64 && a.mimeType?.startsWith("image/")).length > 1;
  const wantsCapCutDirect = selectedModel === "capcut-studio" || hasAttachedVideo || hasMultipleImages || /\b(capcut|legenda|legendas|cortar|corte|reels|tiktok|filtro|velocidade|montagem)\b/i.test(
    params.prompt || ""
  );
  const englishPrompt = await translateVideoPromptToEnglish(
    params.prompt || "Cinematic smooth motion scene, high detail"
  );
  if (wantsCapCutDirect) {
    const edited = await processVideoWithFfmpegCapCut({
      prompt: englishPrompt,
      aspectRatio: safeRatio,
      durationSeconds: duration,
      filter: safeFilter,
      speed: safeSpeed,
      captionText: cleanCaption,
      attachments: params.attachments,
      useUploadedImage: params.useUploadedImage
    });
    return {
      ...edited,
      ...cleanCaption ? { srtContent: buildSrtCaption(cleanCaption, edited.durationSeconds) } : {}
    };
  }
  const attachedImg = params.attachments?.find(
    (a) => a.dataBase64 && a.mimeType?.startsWith("image/")
  );
  const hasRefImage = Boolean(attachedImg?.dataBase64) && params.useUploadedImage !== false;
  const tryLtxDistilled = async () => {
    const host = "https://lightricks-ltx-video-distilled.hf.space";
    let fileData = null;
    if (hasRefImage && attachedImg?.dataBase64) {
      fileData = await uploadImageToGradioSpace(
        host,
        Buffer.from(attachedImg.dataBase64, "base64"),
        attachedImg.name || "frame.png",
        attachedImg.mimeType || "image/png"
      );
    }
    const endpointPath = fileData ? "image_to_video" : "text_to_video";
    const mode = fileData ? "image-to-video" : "text-to-video";
    const res = await callGradioVideoSpace({
      host,
      endpointPath,
      data: [
        englishPrompt,
        "worst quality, inconsistent motion, blurry, jittery, distorted",
        fileData,
        null,
        dims.ltxHeight,
        dims.ltxWidth,
        mode,
        duration,
        9,
        Math.floor(Math.random() * 1e5),
        true,
        1,
        true
      ],
      timeoutMs: 65e3
    });
    const ext = res.mimeType === "video/webm" ? "webm" : "mp4";
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: "free-video/ltx-video-distilled"
    };
  };
  const tryWan21 = async () => {
    const host = "https://multimodalart-wan2-1-fast.hf.space";
    const keyframe = await generateFreeKeyframeImage({
      englishPrompt,
      width: dims.wanWidth,
      height: dims.wanHeight,
      attachments: params.attachments
    });
    const fileData = await uploadImageToGradioSpace(
      host,
      keyframe.buffer,
      keyframe.filename,
      keyframe.mimeType
    );
    const res = await callGradioVideoSpace({
      host,
      endpointPath: "generate_video",
      data: [
        fileData,
        englishPrompt,
        dims.wanHeight,
        dims.wanWidth,
        "bright tones, overexposed, static, blurred details, worst quality, low quality",
        duration,
        1,
        4,
        Math.floor(Math.random() * 1e5),
        true
      ],
      timeoutMs: 75e3
    });
    const ext = res.mimeType === "video/webm" ? "webm" : "mp4";
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: "free-video/wan-2.1-fast"
    };
  };
  const tryLtx23 = async () => {
    const host = "https://lightricks-ltx-2-3.hf.space";
    const keyframe = await generateFreeKeyframeImage({
      englishPrompt,
      width: dims.wanWidth,
      height: dims.wanHeight,
      attachments: params.attachments
    });
    const fileData = await uploadImageToGradioSpace(
      host,
      keyframe.buffer,
      keyframe.filename,
      keyframe.mimeType
    );
    const res = await callGradioVideoSpace({
      host,
      endpointPath: "generate_video",
      data: [
        fileData,
        englishPrompt,
        duration,
        false,
        Math.floor(Math.random() * 1e3),
        true,
        dims.wanHeight,
        dims.wanWidth
      ],
      timeoutMs: 75e3
    });
    const ext = res.mimeType === "video/webm" ? "webm" : "mp4";
    return {
      videoBuffer: res.buffer,
      mimeType: res.mimeType,
      filename: `kash_video_${Date.now().toString().slice(-6)}.${ext}`,
      durationSeconds: duration,
      aspectRatio: safeRatio,
      modelUsed: "free-video/ltx-2.3"
    };
  };
  const orderedProviders = selectedModel === "wan-2.1" ? [tryWan21, tryLtxDistilled, tryLtx23] : [tryLtxDistilled, tryWan21, tryLtx23];
  let generated = null;
  for (const runner of orderedProviders) {
    try {
      generated = await runner();
      break;
    } catch {
    }
  }
  if (!generated) {
    const fallbackVid = await processVideoWithFfmpegCapCut({
      prompt: englishPrompt,
      aspectRatio: safeRatio,
      durationSeconds: duration,
      filter: safeFilter,
      speed: safeSpeed,
      captionText: cleanCaption,
      attachments: params.attachments,
      useUploadedImage: params.useUploadedImage
    });
    return {
      ...fallbackVid,
      ...cleanCaption ? { srtContent: buildSrtCaption(cleanCaption, fallbackVid.durationSeconds) } : {}
    };
  }
  const needsCapCutPost = safeFilter !== "original" || Math.abs(safeSpeed - 1) > 0.02 || Boolean(cleanCaption);
  if (needsCapCutPost) {
    const postEdited = await processVideoWithFfmpegCapCut({
      prompt: englishPrompt,
      aspectRatio: safeRatio,
      durationSeconds: generated.durationSeconds,
      filter: safeFilter,
      speed: safeSpeed,
      captionText: cleanCaption,
      inputVideoBuffer: generated.videoBuffer,
      inputVideoMimeType: generated.mimeType
    });
    return {
      ...postEdited,
      modelUsed: `${generated.modelUsed}+capcut`,
      ...cleanCaption ? { srtContent: buildSrtCaption(cleanCaption, postEdited.durationSeconds) } : {}
    };
  }
  return generated;
}
async function analyzeAttachmentsVisually(params) {
  const imageParts = [];
  for (const att of params.attachments) {
    if (att.dataBase64 && att.mimeType?.startsWith("image/")) {
      imageParts.push({
        inlineData: { data: att.dataBase64, mimeType: att.mimeType }
      });
    }
  }
  if (!imageParts.length) {
    return "Nenhuma imagem foi anexada nesta conversa.";
  }
  const response = await withRetry(
    () => ai.models.generateContent({
      model: "gemini-3.1-flash-lite",
      contents: [
        {
          role: "user",
          parts: [
            ...imageParts,
            {
              text: `${params.question || "Descreva a imagem em detalhes e transcreva todo texto vis\xEDvel (OCR) fielmente."}`
            }
          ]
        }
      ]
    })
  );
  return (response.text || "").trim() || "Imagem analisada sem texto identific\xE1vel.";
}
async function enrichAttachmentsForAnyModel(attachments, modelSupportsNativeVision) {
  if (!attachments.length) return attachments;
  return Promise.all(
    attachments.map(async (att) => {
      if (att.textPreview && att.textPreview.trim()) {
        return att;
      }
      if (att.mimeType?.startsWith("image/") && att.dataBase64) {
        if (modelSupportsNativeVision) return att;
        if (process.env.GEMINI_API_KEY?.trim()) {
          try {
            const visualText = await analyzeAttachmentsVisually({
              question: "Descreva esta imagem detalhadamente e realize OCR completo de todo texto, c\xF3digo, n\xFAmeros ou tabelas vis\xEDveis.",
              attachments: [att]
            });
            return {
              ...att,
              textPreview: `[An\xE1lise Visual e OCR da imagem ${att.name}]:
${visualText}`
            };
          } catch {
            return att;
          }
        }
        return att;
      }
      const extracted = await extractServerAttachmentText(att);
      if (extracted) {
        return {
          ...att,
          textPreview: extracted
        };
      }
      return att;
    })
  );
}
var UNIVERSAL_TOOL_DEFS = [
  {
    name: "web_search",
    description: "Pesquisa em tempo real na internet para not\xEDcias, documenta\xE7\xE3o t\xE9cnica, pre\xE7os, eventos recentes e verifica\xE7\xE3o de fatos. Sempre use antes de afirmar informa\xE7\xF5es atuais.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Termos objetivos de busca na web." }
      },
      required: ["query"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        query: { type: Type2.STRING, description: "Termos objetivos de busca na web." }
      },
      required: ["query"]
    }
  },
  {
    name: "read_webpage",
    description: "Abre uma URL p\xFAblica espec\xEDfica e extrai seu t\xEDtulo, conte\xFAdo textual limpo e links principais para an\xE1lise aprofundada.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "URL p\xFAblica completa iniciando com https://." }
      },
      required: ["url"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        url: { type: Type2.STRING, description: "URL p\xFAblica completa iniciando com https://." }
      },
      required: ["url"]
    }
  },
  {
    name: "generate_image",
    description: "Gera ou edita fotos e imagens reais usando o motor visual multi-provedor da KASH IA (FLUX.1 Schnell, Gemini Imagen 2K, Stable Diffusion 3.5) para fotos realistas, logotipos, ilustra\xE7\xF5es, arte 3D, banners, remo\xE7\xE3o de fundo ou varia\xE7\xF5es.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descri\xE7\xE3o visual detalhada da foto, imagem ou edi\xE7\xE3o." },
        style: {
          type: "string",
          enum: ["padrao", "logo", "ilustracao", "realista", "banner", "3d", "cinematografico", "remover_fundo", "variacao"],
          description: "Estilo ou modo de edi\xE7\xE3o visual."
        },
        model: {
          type: "string",
          enum: ["auto", "flux-schnell", "gemini-imagen", "sd-3.5"],
          description: "Motor de gera\xE7\xE3o de fotos: auto, flux-schnell, gemini-imagen ou sd-3.5."
        },
        aspectRatio: {
          type: "string",
          enum: ["1:1", "16:9", "9:16", "4:3", "3:4"],
          description: "Propor\xE7\xE3o da imagem."
        },
        quality: {
          type: "string",
          enum: ["padrao", "alta"],
          description: "Qualidade da renderiza\xE7\xE3o."
        },
        useUploadedImage: {
          type: "boolean",
          description: "Define true para editar ou criar varia\xE7\xE3o da imagem anexada pelo usu\xE1rio."
        }
      },
      required: ["prompt"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        prompt: { type: Type2.STRING, description: "Descri\xE7\xE3o visual detalhada da foto, imagem ou edi\xE7\xE3o." },
        style: {
          type: Type2.STRING,
          description: "padrao, logo, ilustracao, realista, banner, 3d, cinematografico, remover_fundo ou variacao."
        },
        model: {
          type: Type2.STRING,
          description: "auto, flux-schnell, gemini-imagen ou sd-3.5."
        },
        aspectRatio: {
          type: Type2.STRING,
          description: "1:1, 16:9, 9:16, 4:3 ou 3:4."
        },
        quality: {
          type: Type2.STRING,
          description: "padrao ou alta."
        },
        useUploadedImage: {
          type: Type2.BOOLEAN,
          description: "True para editar a imagem enviada pelo usu\xE1rio."
        }
      },
      required: ["prompt"]
    }
  },
  {
    name: "generate_video",
    description: "Cria ou edita v\xEDdeos MP4 reais gratuitamente com IA (LTX-Video, Wan 2.1) e editor estilo CapCut Studio (cortes, enquadramento Reels 9:16, filtros cinematogr\xE1fico/vibrante/P&B/neon, velocidade e legendas na tela). Use sempre que o usu\xE1rio pedir v\xEDdeo, clipe, anima\xE7\xE3o ou edi\xE7\xE3o CapCut.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "Descri\xE7\xE3o da cena ou instru\xE7\xF5es de edi\xE7\xE3o estilo CapCut."
        },
        model: {
          type: "string",
          enum: ["auto", "capcut-studio", "ltx-video", "wan-2.1"],
          description: "Motor de cria\xE7\xE3o ou edi\xE7\xE3o: capcut-studio (edi\xE7\xE3o/cortes/legendas), ltx-video, wan-2.1 ou auto."
        },
        aspectRatio: {
          type: "string",
          enum: ["16:9", "9:16", "1:1"],
          description: "Propor\xE7\xE3o do v\xEDdeo (16:9 horizontal, 9:16 Reels/CapCut, 1:1 quadrado)."
        },
        durationSeconds: {
          type: "number",
          description: "Dura\xE7\xE3o desejada em segundos (entre 2 e 5). Padr\xE3o: 3."
        },
        filter: {
          type: "string",
          enum: ["original", "cinematografico", "vibrante", "pb", "neon"],
          description: "Filtro visual estilo CapCut."
        },
        speed: {
          type: "number",
          description: "Velocidade de reprodu\xE7\xE3o (0.75, 1, 1.25 ou 1.5)."
        },
        captionText: {
          type: "string",
          description: "Texto curto de legenda/gancho para gravar sobre o v\xEDdeo no estilo CapCut."
        },
        useUploadedImage: {
          type: "boolean",
          description: "True para animar ou editar imagem/v\xEDdeo enviado pelo usu\xE1rio neste turno."
        }
      },
      required: ["prompt"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        prompt: {
          type: Type2.STRING,
          description: "Descri\xE7\xE3o da cena ou instru\xE7\xF5es de edi\xE7\xE3o CapCut."
        },
        model: {
          type: Type2.STRING,
          description: "auto, capcut-studio, ltx-video ou wan-2.1."
        },
        aspectRatio: {
          type: Type2.STRING,
          description: "16:9, 9:16 ou 1:1."
        },
        durationSeconds: {
          type: Type2.NUMBER,
          description: "Dura\xE7\xE3o em segundos (2 a 5)."
        },
        filter: {
          type: Type2.STRING,
          description: "original, cinematografico, vibrante, pb ou neon."
        },
        speed: {
          type: Type2.NUMBER,
          description: "Velocidade (0.75, 1, 1.25 ou 1.5)."
        },
        captionText: {
          type: Type2.STRING,
          description: "Legenda curta opcional para exibir sobre o v\xEDdeo."
        },
        useUploadedImage: {
          type: Type2.BOOLEAN,
          description: "True para animar/editar m\xEDdia enviada."
        }
      },
      required: ["prompt"]
    }
  },
  {
    name: "analyze_uploaded_image",
    description: "Extrai texto (OCR) e analisa detalhes visuais de imagens enviadas pelo usu\xE1rio.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "O que investigar ou extrair da imagem." }
      },
      required: ["question"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        question: { type: Type2.STRING, description: "O que investigar ou extrair da imagem." }
      },
      required: ["question"]
    }
  },
  {
    name: "generate_document",
    description: "Gera e armazena REALMENTE um arquivo executivo para download no servidor em PDF, DOCX, XLSX, PPTX, CSV, TXT, MD, HTML ou ZIP. Para PDF e DOCX, prefira estruturar com `title`, `subtitle` e array `sections` contendo `heading`, `body`, `bullets` e `table` (headers + rows) para renderiza\xE7\xE3o visual premium.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        format: {
          type: "string",
          enum: ["pdf", "docx", "xlsx", "pptx", "csv", "txt", "md", "html", "zip"]
        },
        filename: { type: "string", description: "Nome do arquivo com extens\xE3o." },
        title: { type: "string", description: "T\xEDtulo principal do documento." },
        subtitle: { type: "string", description: "Subt\xEDtulo ou resumo introdut\xF3rio no cabe\xE7alho." },
        content: { type: "string", description: "Texto introdut\xF3rio ou conte\xFAdo em Markdown limpo (headings, listas, tabelas)." },
        sections: {
          type: "array",
          description: "Se\xE7\xF5es estruturadas com t\xEDtulo, texto, t\xF3picos e tabela opcional.",
          items: {
            type: "object",
            properties: {
              heading: { type: "string" },
              body: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              table: {
                type: "object",
                properties: {
                  headers: { type: "array", items: { type: "string" } },
                  rows: { type: "array", items: { type: "array", items: { type: "string" } } }
                }
              }
            }
          }
        },
        sheets: {
          type: "array",
          description: "Abas de planilha para XLSX ou CSV.",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              columns: { type: "array", items: { type: "string" } },
              rows: { type: "array", items: { type: "array", items: { type: "string" } } }
            }
          }
        },
        slides: {
          type: "array",
          description: "Slides estruturados para PPTX.",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              subtitle: { type: "string" },
              body: { type: "string" },
              bullets: { type: "array", items: { type: "string" } },
              notes: { type: "string" }
            }
          }
        },
        files: {
          type: "array",
          description: "Lista de arquivos { path, content } para gerar pacote ZIP multi-arquivo.",
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              content: { type: "string" }
            },
            required: ["path", "content"]
          }
        },
        projectName: { type: "string", description: "Nome do projeto na Biblioteca." }
      },
      required: ["format", "filename"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        format: {
          type: Type2.STRING,
          description: "Formato real: pdf, docx, xlsx, pptx, csv, txt, md, html ou zip."
        },
        filename: { type: Type2.STRING, description: "Nome do arquivo com extens\xE3o." },
        title: { type: Type2.STRING },
        subtitle: { type: Type2.STRING },
        content: { type: Type2.STRING },
        sections: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              heading: { type: Type2.STRING },
              body: { type: Type2.STRING },
              bullets: { type: Type2.ARRAY, items: { type: Type2.STRING } }
            }
          }
        },
        sheets: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              name: { type: Type2.STRING },
              columns: { type: Type2.ARRAY, items: { type: Type2.STRING } },
              rows: { type: Type2.ARRAY, items: { type: Type2.ARRAY, items: { type: Type2.STRING } } }
            }
          }
        },
        slides: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              title: { type: Type2.STRING },
              subtitle: { type: Type2.STRING },
              body: { type: Type2.STRING },
              bullets: { type: Type2.ARRAY, items: { type: Type2.STRING } }
            }
          }
        },
        files: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              path: { type: Type2.STRING },
              content: { type: Type2.STRING }
            },
            required: ["path", "content"]
          }
        },
        projectName: { type: Type2.STRING }
      },
      required: ["format", "filename"]
    }
  },
  {
    name: "create_project",
    description: "Cria um aplicativo, site completo ou projeto multi-arquivo real na Biblioteca do usu\xE1rio E gera automaticamente o pacote ZIP completo para download. Suporta estrutura Android APK (Capacitor/Gradle) quando solicitada.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        projectName: { type: "string", description: "Nome do projeto/aplicativo." },
        files: {
          type: "array",
          description: "Lista completa de arquivos do projeto com caminho e c\xF3digo.",
          items: {
            type: "object",
            properties: {
              path: { type: "string" },
              content: { type: "string" }
            },
            required: ["path", "content"]
          }
        },
        includeAndroidApkStructure: {
          type: "boolean",
          description: "Se true, inclui capacitor.config.json, AndroidManifest.xml, build.gradle e BUILD_ANDROID_APK.md."
        },
        androidPackageId: {
          type: "string",
          description: "Ex: com.kashia.meuapp"
        }
      },
      required: ["projectName", "files"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        projectName: { type: Type2.STRING },
        files: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              path: { type: Type2.STRING },
              content: { type: Type2.STRING }
            },
            required: ["path", "content"]
          }
        },
        includeAndroidApkStructure: { type: Type2.BOOLEAN },
        androidPackageId: { type: Type2.STRING }
      },
      required: ["projectName", "files"]
    }
  },
  {
    name: "workspace_file_manager",
    description: "Lista, l\xEA, atualiza ou converte arquivos salvos na Biblioteca/\xC1rea de Trabalho do usu\xE1rio (ex: converter para PDF, DOCX, XLSX, PPTX, HTML, TXT ou ZIP, ou editar c\xF3digo existente).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "read", "update", "convert"] },
        fileId: { type: "number", description: "ID do arquivo na Biblioteca." },
        filename: { type: "string", description: "Nome parcial ou exato do arquivo." },
        newContent: { type: "string", description: "Novo conte\xFAdo completo para update." },
        targetFormat: {
          type: "string",
          enum: ["pdf", "docx", "xlsx", "pptx", "csv", "txt", "md", "html", "zip"]
        },
        confirmed: {
          type: "boolean",
          description: "Necess\xE1rio true para sobrescrever conte\xFAdo existente."
        }
      },
      required: ["action"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        action: { type: Type2.STRING },
        fileId: { type: Type2.NUMBER },
        filename: { type: Type2.STRING },
        newContent: { type: Type2.STRING },
        targetFormat: { type: Type2.STRING },
        confirmed: { type: Type2.BOOLEAN }
      },
      required: ["action"]
    }
  },
  {
    name: "execute_code_sandbox",
    description: "Executa c\xF3digo JavaScript/TypeScript (incluindo Promises/async) ou valida JSON em um sandbox isolado seguro no servidor para testar l\xF3gica, algoritmos, c\xE1lculos ou detectar erros reais.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "C\xF3digo JavaScript, TypeScript ou JSON para executar/validar." },
        language: { type: "string", enum: ["javascript", "typescript", "json"] }
      },
      required: ["code"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        code: { type: Type2.STRING },
        language: { type: Type2.STRING }
      },
      required: ["code"]
    }
  },
  {
    name: "smart_calculator",
    description: "Executa c\xE1lculos matem\xE1ticos exatos, porcentagens, juros compostos (jurosCompostos(capital, taxaPct, meses)), m\xE9dias (media(...)) e express\xF5es cient\xEDficas.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        expression: {
          type: "string",
          description: 'Express\xE3o matem\xE1tica, ex: "(1250 * 1.18) + pct(500, 15)" ou "jurosCompostos(1000, 2, 12)".'
        }
      },
      required: ["expression"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        expression: { type: Type2.STRING }
      },
      required: ["expression"]
    }
  },
  {
    name: "generate_diagram",
    description: "Cria diagramas, fluxogramas, arquitetura ou mapas mentais em sintaxe Mermaid e opcionalmente salva um visualizador HTML interativo para download.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        mermaidCode: { type: "string", description: "C\xF3digo Mermaid v\xE1lido (flowchart TD, sequenceDiagram, etc)." },
        saveInteractiveHtml: { type: "boolean" }
      },
      required: ["title", "mermaidCode"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        title: { type: Type2.STRING },
        mermaidCode: { type: Type2.STRING },
        saveInteractiveHtml: { type: Type2.BOOLEAN }
      },
      required: ["title", "mermaidCode"]
    }
  },
  {
    name: "create_prompt_pack",
    description: "Cria e opcionalmente salva um pacote profissional de engenharia de prompts em Markdown (.md) pronto para copiar ou exportar.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        targetAi: { type: "string", description: "Ex: KASH IA, Gemini, ChatGPT, Claude, Midjourney." },
        promptContent: { type: "string", description: "Texto completo do prompt estruturado." },
        saveFile: { type: "boolean" }
      },
      required: ["title", "promptContent"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        title: { type: Type2.STRING },
        targetAi: { type: Type2.STRING },
        promptContent: { type: Type2.STRING },
        saveFile: { type: Type2.BOOLEAN }
      },
      required: ["title", "promptContent"]
    }
  },
  {
    name: "create_project_plan",
    description: "Organiza metas, fases, tarefas, prioridades e respons\xE1veis em um plano estruturado e gera arquivo XLSX ou Markdown para acompanhamento.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        projectTitle: { type: "string" },
        exportFormat: { type: "string", enum: ["xlsx", "md", "pdf"] },
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              fase: { type: "string" },
              tarefa: { type: "string" },
              prioridade: { type: "string" },
              prazo: { type: "string" },
              status: { type: "string" }
            },
            required: ["tarefa"]
          }
        }
      },
      required: ["projectTitle", "tasks"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        projectTitle: { type: Type2.STRING },
        exportFormat: { type: Type2.STRING },
        tasks: {
          type: Type2.ARRAY,
          items: {
            type: Type2.OBJECT,
            properties: {
              fase: { type: Type2.STRING },
              tarefa: { type: Type2.STRING },
              prioridade: { type: Type2.STRING },
              prazo: { type: Type2.STRING },
              status: { type: Type2.STRING }
            },
            required: ["tarefa"]
          }
        }
      },
      required: ["projectTitle", "tasks"]
    }
  },
  {
    name: "call_integration",
    description: 'Lista ou aciona uma integra\xE7\xE3o externa configurada pelo usu\xE1rio no m\xF3dulo KASH Connect (APIs REST, Webhooks ou RSS p\xFAblicos). Use action="list" primeiro se n\xE3o souber o ID ou nome.',
    parametersJsonSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "call"] },
        integrationId: { type: "number", description: "ID da integra\xE7\xE3o no KASH Connect." },
        integrationName: { type: "string", description: "Nome parcial ou exato da integra\xE7\xE3o." },
        payloadJson: { type: "string", description: "JSON string opcional para body POST/PUT/PATCH." },
        queryParamsJson: {
          type: "string",
          description: 'JSON string opcional com par\xE2metros de query (ex: {"q":"teste"}).'
        }
      },
      required: ["action"]
    },
    geminiParams: {
      type: Type2.OBJECT,
      properties: {
        action: { type: Type2.STRING },
        integrationId: { type: Type2.NUMBER },
        integrationName: { type: Type2.STRING },
        payloadJson: { type: Type2.STRING },
        queryParamsJson: { type: Type2.STRING }
      },
      required: ["action"]
    }
  }
];
function getGeminiFunctionDeclarations() {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.geminiParams
  }));
}
function getOpenAITools() {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parametersJsonSchema
    }
  }));
}
function getAnthropicTools() {
  return UNIVERSAL_TOOL_DEFS.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parametersJsonSchema
  }));
}
async function executeKashTool(toolName, rawArgs, ctx) {
  const startedAt = Date.now();
  const label = TOOL_LABELS[toolName] || toolName;
  ctx.onToolEvent?.({ toolName, label, status: "running" });
  const registerSavedFile = (file) => {
    ctx.collectedSavedFiles.push(file);
    ctx.onFileCreated?.(file);
  };
  const denyToolAccess = (reason, requiredPlan) => {
    logToolAudit({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      modelId: ctx.modelId,
      toolName,
      status: "blocked",
      durationMs: Date.now() - startedAt,
      detail: reason
    });
    ctx.onToolEvent?.({ toolName, label, status: "error", detail: reason });
    return {
      ok: false,
      data: {
        error: reason,
        upgradeRequired: true,
        requiredPlan: requiredPlan || "pro"
      }
    };
  };
  try {
    if (ctx.signal?.aborted) {
      const abortErr = new Error("Execu\xE7\xE3o de ferramenta cancelada pelo usu\xE1rio.");
      abortErr.name = "AbortError";
      throw abortErr;
    }
    checkToolRateLimit(ctx.userId, "tool");
    if (toolName === "web_search") {
      const access = await checkUserFeatureAccess(ctx.userId, "web_search");
      if (!access.allowed) {
        return denyToolAccess(access.reason || "Pesquisa na Web bloqueada para este plano.", access.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, "web");
      const query = String(rawArgs.query || "").trim();
      const result = await runRealWebSearch(query, ctx.signal);
      for (const s of result.sources) {
        if (!ctx.collectedSources.has(s.uri)) {
          ctx.collectedSources.set(s.uri, s);
        }
      }
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: query
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: `${result.sources.length} fontes encontradas`
      });
      return { ok: true, data: result };
    }
    if (toolName === "read_webpage") {
      const access = await checkUserFeatureAccess(ctx.userId, "web_search");
      if (!access.allowed) {
        return denyToolAccess(access.reason || "Leitura web bloqueada para este plano.", access.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, "web");
      const url = String(rawArgs.url || "").trim();
      const page = await runReadWebpage(url, ctx.signal);
      if (!ctx.collectedSources.has(page.url)) {
        ctx.collectedSources.set(page.url, { title: page.title, uri: page.url });
      }
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: page.url
      });
      ctx.onToolEvent?.({ toolName, label, status: "completed", detail: page.title });
      return { ok: true, data: page };
    }
    if (toolName === "generate_image") {
      const imgQuota = await checkUserQuota(ctx.userId, "image");
      if (!imgQuota.allowed) {
        return denyToolAccess(
          imgQuota.reason || "Limite di\xE1rio de cria\xE7\xE3o de imagens atingido.",
          "pro"
        );
      }
      checkToolRateLimit(ctx.userId, "image");
      const prompt = String(rawArgs.prompt || "").trim();
      if (!prompt) throw new Error("Prompt visual vazio.");
      let res;
      try {
        res = await generateUniversalImage({
          prompt,
          style: (typeof rawArgs.style === "string" && rawArgs.style !== "padrao" ? rawArgs.style : ctx.imageOptions?.style) || "padrao",
          model: (typeof rawArgs.model === "string" && rawArgs.model !== "auto" ? rawArgs.model : ctx.imageOptions?.model) || "auto",
          aspectRatio: (typeof rawArgs.aspectRatio === "string" ? rawArgs.aspectRatio : void 0) || ctx.imageOptions?.aspectRatio || "1:1",
          quality: (rawArgs.quality === "alta" || rawArgs.quality === "padrao" ? rawArgs.quality : ctx.imageOptions?.quality) || "padrao",
          useUploadedImage: Boolean(rawArgs.useUploadedImage),
          attachments: ctx.attachments
        });
      } catch (imgErr) {
        const formatted = formatGeminiError(imgErr);
        const isQuotaOrUnavailable = formatted.status === 429 || formatted.status === 503 || formatted.status === 403;
        const cleanDetail = isQuotaOrUnavailable ? "Servi\xE7o visual temporariamente indispon\xEDvel no momento." : formatted.message;
        logToolAudit({
          userId: ctx.userId,
          conversationId: ctx.conversationId,
          modelId: ctx.modelId,
          toolName,
          status: "error",
          durationMs: Date.now() - startedAt,
          detail: cleanDetail
        });
        ctx.onToolEvent?.({
          toolName,
          label,
          status: "error",
          detail: cleanDetail
        });
        return {
          ok: false,
          data: {
            error: "A gera\xE7\xE3o de imagens est\xE1 temporariamente indispon\xEDvel neste momento. Informe o usu\xE1rio de forma breve (m\xE1ximo 2 frases curtas) que n\xE3o foi poss\xEDvel gerar a imagem agora e que pode ajud\xE1-lo com outras tarefas. N\xE3o gere listas, tabelas, prompts prontos nem mencione tempos de espera, planos, limites ou chaves de API."
          }
        };
      }
      ctx.collectedImages.push(...res.images);
      await recordUsageLog({
        userId: ctx.userId,
        actionType: "image",
        modelId: res.modelUsed || "gemini-3.1-flash-lite-image",
        inputTokens: Math.max(1, Math.ceil(prompt.length / 4)),
        outputTokens: 320,
        detail: `Imagem via ferramenta (${res.images.length})`
      }).catch(() => void 0);
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: `${res.images.length} imagem(ns)`
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: `${res.images.length} imagem(ns) \xB7 ${res.modelUsed}`
      });
      return {
        ok: true,
        data: {
          generatedCount: res.images.length,
          modelUsed: res.modelUsed,
          caption: res.caption || "Imagem gerada e exibida ao usu\xE1rio."
        }
      };
    }
    if (toolName === "generate_video") {
      const vidQuota = await checkUserQuota(ctx.userId, "video");
      if (!vidQuota.allowed) {
        return denyToolAccess(
          vidQuota.reason || "Limite di\xE1rio de cria\xE7\xE3o/edi\xE7\xE3o de v\xEDdeos atingido.",
          "pro"
        );
      }
      checkToolRateLimit(ctx.userId, "image");
      const prompt = String(rawArgs.prompt || "").trim();
      if (!prompt) throw new Error("Descreva a cena ou edi\xE7\xE3o do v\xEDdeo.");
      let vidRes;
      try {
        vidRes = await generateUniversalVideo({
          prompt,
          model: (typeof rawArgs.model === "string" && rawArgs.model !== "auto" ? rawArgs.model : ctx.videoOptions?.model) || "auto",
          aspectRatio: (typeof rawArgs.aspectRatio === "string" ? rawArgs.aspectRatio : void 0) || ctx.videoOptions?.aspectRatio || "16:9",
          durationSeconds: (typeof rawArgs.durationSeconds === "number" ? rawArgs.durationSeconds : void 0) || ctx.videoOptions?.durationSeconds || 3,
          filter: (typeof rawArgs.filter === "string" && rawArgs.filter !== "original" ? rawArgs.filter : ctx.videoOptions?.filter) || "original",
          speed: (typeof rawArgs.speed === "number" ? rawArgs.speed : void 0) || ctx.videoOptions?.speed || 1,
          captionText: (typeof rawArgs.captionText === "string" ? rawArgs.captionText : void 0) || ctx.videoOptions?.captionText || "",
          useUploadedImage: Boolean(rawArgs.useUploadedImage),
          attachments: ctx.attachments
        });
      } catch (vidErr) {
        const cleanDetail = vidErr instanceof Error ? vidErr.message : "Servi\xE7o gratuito de gera\xE7\xE3o de v\xEDdeo temporariamente indispon\xEDvel.";
        logToolAudit({
          userId: ctx.userId,
          conversationId: ctx.conversationId,
          modelId: ctx.modelId,
          toolName,
          status: "error",
          durationMs: Date.now() - startedAt,
          detail: cleanDetail
        });
        ctx.onToolEvent?.({
          toolName,
          label,
          status: "error",
          detail: cleanDetail
        });
        return {
          ok: false,
          data: {
            error: "A gera\xE7\xE3o gratuita de v\xEDdeos est\xE1 temporariamente indispon\xEDvel agora. Informe o usu\xE1rio brevemente em 1 ou 2 frases curtas para tentar novamente em instantes, sem mencionar chaves de API."
          }
        };
      }
      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: ctx.projectTitle,
        filename: vidRes.filename,
        mimeType: vidRes.mimeType,
        language: vidRes.mimeType === "video/webm" ? "webm" : "mp4",
        content: vidRes.videoBuffer.toString("base64"),
        isBinary: true,
        sizeBytes: vidRes.videoBuffer.byteLength
      });
      registerSavedFile(saved);
      let savedSrt = null;
      if (vidRes.srtContent) {
        const srtFilename = vidRes.filename.replace(/\.(mp4|webm)$/i, ".srt");
        savedSrt = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: srtFilename,
          mimeType: "text/plain;charset=utf-8",
          language: "text",
          content: vidRes.srtContent,
          isBinary: false,
          sizeBytes: Buffer.byteLength(vidRes.srtContent, "utf8")
        });
        registerSavedFile(savedSrt);
      }
      await recordUsageLog({
        userId: ctx.userId,
        actionType: "video",
        modelId: vidRes.modelUsed,
        inputTokens: Math.max(1, Math.ceil(prompt.length / 4)),
        outputTokens: 600,
        detail: `V\xEDdeo via ferramenta (${vidRes.aspectRatio}, ${vidRes.durationSeconds}s, ${vidRes.modelUsed})`
      }).catch(() => void 0);
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: `${saved.filename} (${saved.sizeBytes}B)`
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: `${vidRes.durationSeconds}s \xB7 ${vidRes.aspectRatio} \xB7 ${vidRes.modelUsed}`
      });
      return {
        ok: true,
        data: {
          fileId: saved.id,
          filename: saved.filename,
          durationSeconds: vidRes.durationSeconds,
          aspectRatio: vidRes.aspectRatio,
          modelUsed: vidRes.modelUsed,
          downloadUrl: `/api/files/${saved.id}/download`,
          ...savedSrt ? { srtFileId: savedSrt.id, srtFilename: savedSrt.filename } : {},
          message: `V\xEDdeo MP4 (${vidRes.durationSeconds}s, ${vidRes.aspectRatio}, motor ${vidRes.modelUsed}) processado com sucesso e salvo na Biblioteca para reprodu\xE7\xE3o imediata.`
        }
      };
    }
    if (toolName === "analyze_uploaded_image") {
      const question = String(rawArgs.question || "").trim();
      const analysis = await analyzeAttachmentsVisually({
        question,
        attachments: ctx.attachments
      });
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt
      });
      ctx.onToolEvent?.({ toolName, label, status: "completed" });
      return { ok: true, data: { analysis } };
    }
    if (toolName === "generate_document") {
      const docAccess = await checkUserFeatureAccess(ctx.userId, "document_generation");
      if (!docAccess.allowed) {
        return denyToolAccess(docAccess.reason || "Gera\xE7\xE3o de documentos bloqueada para este plano.", docAccess.requiredPlan);
      }
      const formatRaw = String(rawArgs.format || "pdf").toLowerCase();
      const allowed = [
        "pdf",
        "docx",
        "xlsx",
        "pptx",
        "csv",
        "txt",
        "md",
        "html",
        "zip"
      ];
      const format = allowed.includes(
        formatRaw
      ) ? formatRaw : "pdf";
      const docResult = await generateRealDocument({
        format,
        filename: String(rawArgs.filename || `documento.${format}`),
        title: typeof rawArgs.title === "string" ? rawArgs.title : void 0,
        subtitle: typeof rawArgs.subtitle === "string" ? rawArgs.subtitle : void 0,
        content: typeof rawArgs.content === "string" ? rawArgs.content : void 0,
        sections: Array.isArray(rawArgs.sections) ? rawArgs.sections : void 0,
        sheets: Array.isArray(rawArgs.sheets) ? rawArgs.sheets : void 0,
        slides: Array.isArray(rawArgs.slides) ? rawArgs.slides : void 0,
        files: Array.isArray(rawArgs.files) ? rawArgs.files.filter((f) => f && typeof (f.path || f.filename) === "string").map((f) => ({
          path: String(f.path || f.filename),
          content: String(f.content ?? "")
        })) : void 0
      });
      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: typeof rawArgs.projectName === "string" && rawArgs.projectName.trim() ? rawArgs.projectName : ctx.projectTitle,
        filename: docResult.filename,
        mimeType: docResult.mimeType,
        language: docResult.language,
        content: docResult.storedContent,
        isBinary: docResult.isBinary,
        sizeBytes: docResult.sizeBytes
      });
      registerSavedFile(saved);
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: `${saved.filename} (${saved.sizeBytes}B)`
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: saved.filename
      });
      return {
        ok: true,
        data: {
          fileId: saved.id,
          filename: saved.filename,
          format,
          sizeBytes: saved.sizeBytes,
          downloadUrl: `/api/files/${saved.id}/download`,
          message: `Arquivo ${saved.filename} gerado e salvo na Biblioteca para download imediato.`
        }
      };
    }
    if (toolName === "create_project") {
      const appAccess = await checkUserFeatureAccess(ctx.userId, "app_builder");
      if (!appAccess.allowed) {
        return denyToolAccess(appAccess.reason || "Cria\xE7\xE3o de aplicativos bloqueada para este plano.", appAccess.requiredPlan);
      }
      const projectName = sanitizeProjectName(
        typeof rawArgs.projectName === "string" ? rawArgs.projectName : ctx.projectTitle
      );
      let rawFilesInput = rawArgs.files;
      if (typeof rawFilesInput === "string") {
        try {
          rawFilesInput = JSON.parse(rawFilesInput);
        } catch {
          rawFilesInput = [];
        }
      }
      const rawFiles = Array.isArray(rawFilesInput) ? rawFilesInput : [];
      if (!rawFiles.length) {
        throw new Error("Nenhum arquivo informado para o projeto.");
      }
      let normalizedFiles = rawFiles.filter((f) => f && typeof (f.path || f.filename || f.name) === "string").slice(0, 35).map((f) => ({
        path: sanitizeFilename(String(f.path || f.filename || f.name)),
        content: String(f.content ?? "")
      }));
      if (!normalizedFiles.length) {
        throw new Error("Nenhum arquivo v\xE1lido informado para o projeto.");
      }
      const hasCssFile = normalizedFiles.some((f) => /^styles\.css$/i.test(f.path));
      const hasJsFile = normalizedFiles.some((f) => /^app\.js$/i.test(f.path));
      const hasTailwindClasses = normalizedFiles.some(
        (f) => /\bclass(?:Name)?=["'][^"']*\b(?:flex|grid|items-center|justify-between|bg-(?:slate|zinc|neutral|gray|blue|emerald|violet|indigo|red|amber|white|black)|px-\d|py-\d|p-\d|rounded-|space-[xy]-)/i.test(
          f.content
        )
      );
      normalizedFiles = normalizedFiles.map((file) => {
        if (/\.css$/i.test(file.path) && !/box-sizing\s*:\s*border-box/i.test(file.content)) {
          return {
            ...file,
            content: `*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; max-width: 100%; overflow-x: hidden; }
img, video { max-width: 100%; height: auto; }
svg:not([width]):not([class]) { width: 20px; height: 20px; }

${file.content}`
          };
        }
        if (/\.html?$/i.test(file.path)) {
          let html = file.content;
          if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
            const vp = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
            html = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>
  ${vp}`) : `${vp}
${html}`;
          }
          if (hasTailwindClasses && !/cdn\.tailwindcss\.com/i.test(html)) {
            const tw = '<script src="https://cdn.tailwindcss.com"></script>';
            html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${tw}
</head>`) : `${tw}
${html}`;
          }
          if (hasCssFile && !/styles\.css/i.test(html)) {
            const linkTag = '<link rel="stylesheet" href="styles.css" />';
            html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${linkTag}
</head>`) : `${linkTag}
${html}`;
          }
          if (hasJsFile && !/app\.js/i.test(html)) {
            const scriptTag = '<script src="app.js" defer></script>';
            html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `  ${scriptTag}
</body>`) : `${html}
${scriptTag}`;
          }
          return { ...file, content: html };
        }
        return file;
      });
      if (rawArgs.includeAndroidApkStructure) {
        normalizedFiles = buildAndroidCapacitorScaffold({
          appName: projectName,
          packageId: typeof rawArgs.androidPackageId === "string" ? rawArgs.androidPackageId : "com.kashia.app",
          files: normalizedFiles
        });
      }
      const savedIndividual = [];
      for (const entry of normalizedFiles) {
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName,
          filename: entry.path,
          mimeType: guessMimeFromExt(entry.path),
          language: guessLangFromExt(entry.path),
          content: entry.content,
          isBinary: false,
          sizeBytes: Buffer.byteLength(entry.content, "utf8")
        });
        savedIndividual.push(saved);
        registerSavedFile(saved);
      }
      const zipBase = projectName.toLowerCase().replace(/[^a-z0-9-_]+/g, "_") || "projeto_kash";
      const zipDoc = await generateRealDocument({
        format: "zip",
        filename: `${zipBase}.zip`,
        title: projectName,
        files: normalizedFiles
      });
      const savedZip = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: "zip",
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes
      });
      registerSavedFile(savedZip);
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: "success",
        durationMs: Date.now() - startedAt,
        detail: `${projectName} (${normalizedFiles.length} arquivos + ZIP)`
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: `${savedZip.filename} (${normalizedFiles.length} arquivos)`
      });
      return {
        ok: true,
        data: {
          projectName,
          fileCount: savedIndividual.length,
          files: savedIndividual.map((f) => ({ id: f.id, filename: f.filename })),
          zipFile: {
            id: savedZip.id,
            filename: savedZip.filename,
            sizeBytes: savedZip.sizeBytes,
            downloadUrl: `/api/files/${savedZip.id}/download`
          },
          androidReady: Boolean(rawArgs.includeAndroidApkStructure)
        }
      };
    }
    if (toolName === "workspace_file_manager") {
      const action = String(rawArgs.action || "list");
      const userFiles = await db.select().from(workspaceFiles).where(eq5(workspaceFiles.userId, ctx.userId)).orderBy(desc3(workspaceFiles.updatedAt)).limit(40);
      if (action === "list") {
        ctx.onToolEvent?.({
          toolName,
          label,
          status: "completed",
          detail: `${userFiles.length} arquivo(s)`
        });
        return {
          ok: true,
          data: {
            files: userFiles.map((f) => ({
              id: f.id,
              filename: f.filename,
              projectName: f.projectName,
              language: f.language,
              isBinary: f.isBinary,
              sizeBytes: f.sizeBytes
            }))
          }
        };
      }
      const fileId = typeof rawArgs.fileId === "number" ? rawArgs.fileId : void 0;
      const nameQuery = typeof rawArgs.filename === "string" ? rawArgs.filename.toLowerCase().trim() : "";
      const target = (fileId ? userFiles.find((f) => f.id === fileId) : void 0) || (nameQuery ? userFiles.find((f) => f.filename.toLowerCase().includes(nameQuery)) : void 0);
      if (!target) {
        throw new Error("Arquivo n\xE3o encontrado na Biblioteca do usu\xE1rio.");
      }
      if (action === "read") {
        if (target.isBinary) {
          return {
            ok: true,
            data: {
              id: target.id,
              filename: target.filename,
              isBinary: true,
              sizeBytes: target.sizeBytes,
              downloadUrl: `/api/files/${target.id}/download`
            }
          };
        }
        ctx.onToolEvent?.({ toolName, label, status: "completed", detail: target.filename });
        return {
          ok: true,
          data: {
            id: target.id,
            filename: target.filename,
            projectName: target.projectName,
            content: target.content.slice(0, 2e4)
          }
        };
      }
      if (action === "update") {
        if (!rawArgs.confirmed) {
          logToolAudit({
            userId: ctx.userId,
            conversationId: ctx.conversationId,
            modelId: ctx.modelId,
            toolName,
            status: "blocked",
            durationMs: Date.now() - startedAt,
            detail: "update without confirmation"
          });
          return {
            ok: false,
            data: {
              requiresConfirmation: true,
              message: `Confirme com o usu\xE1rio antes de sobrescrever "${target.filename}".`
            }
          };
        }
        if (target.isBinary) {
          throw new Error("N\xE3o \xE9 poss\xEDvel editar texto diretamente em arquivo bin\xE1rio.");
        }
        const nextContent = String(rawArgs.newContent ?? "");
        const [updated] = await db.update(workspaceFiles).set({
          content: nextContent,
          sizeBytes: Buffer.byteLength(nextContent, "utf8"),
          updatedAt: /* @__PURE__ */ new Date()
        }).where(and4(eq5(workspaceFiles.id, target.id), eq5(workspaceFiles.userId, ctx.userId))).returning();
        registerSavedFile(updated);
        ctx.onToolEvent?.({ toolName, label, status: "completed", detail: updated.filename });
        return {
          ok: true,
          data: { id: updated.id, filename: updated.filename, sizeBytes: updated.sizeBytes }
        };
      }
      if (action === "convert") {
        const docAccess = await checkUserFeatureAccess(ctx.userId, "document_generation");
        if (!docAccess.allowed) {
          return denyToolAccess(docAccess.reason || "Convers\xE3o de documentos bloqueada para este plano.", docAccess.requiredPlan);
        }
        const format = String(rawArgs.targetFormat || "pdf").toLowerCase();
        if (target.isBinary) {
          throw new Error("Convers\xE3o direta suporta arquivos textuais, c\xF3digo, CSV e Markdown.");
        }
        const converted = await generateRealDocument({
          format,
          filename: target.filename,
          title: target.filename,
          content: target.content
        });
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: target.projectName,
          filename: converted.filename,
          mimeType: converted.mimeType,
          language: converted.language,
          content: converted.storedContent,
          isBinary: converted.isBinary,
          sizeBytes: converted.sizeBytes
        });
        registerSavedFile(saved);
        ctx.onToolEvent?.({ toolName, label, status: "completed", detail: saved.filename });
        return {
          ok: true,
          data: {
            sourceFilename: target.filename,
            convertedFilename: saved.filename,
            fileId: saved.id,
            downloadUrl: `/api/files/${saved.id}/download`
          }
        };
      }
    }
    if (toolName === "execute_code_sandbox") {
      const appAccess = await checkUserFeatureAccess(ctx.userId, "app_builder");
      if (!appAccess.allowed) {
        return denyToolAccess(appAccess.reason || "Sandbox de c\xF3digo bloqueado para este plano.", appAccess.requiredPlan);
      }
      checkToolRateLimit(ctx.userId, "sandbox");
      const result = await runIsolatedCodeSandboxAsync({
        code: String(rawArgs.code || ""),
        language: typeof rawArgs.language === "string" ? rawArgs.language : "javascript"
      });
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: result.ok ? "success" : "error",
        durationMs: result.durationMs
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: result.ok ? "completed" : "error",
        detail: `${result.durationMs}ms`
      });
      return { ok: result.ok, data: result };
    }
    if (toolName === "smart_calculator") {
      const calc = runSmartCalculator(String(rawArgs.expression || ""));
      logToolAudit({
        userId: ctx.userId,
        conversationId: ctx.conversationId,
        modelId: ctx.modelId,
        toolName,
        status: calc.ok ? "success" : "error",
        durationMs: Date.now() - startedAt,
        detail: calc.expression
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: calc.ok ? "completed" : "error",
        detail: calc.ok ? calc.result : calc.error
      });
      return { ok: calc.ok, data: calc };
    }
    if (toolName === "generate_diagram") {
      const title = String(rawArgs.title || "Diagrama KASH IA").trim();
      const mermaidCode = String(rawArgs.mermaidCode || "").trim();
      if (!mermaidCode) throw new Error("C\xF3digo Mermaid vazio.");
      let savedId = null;
      let savedFilename = null;
      if (rawArgs.saveInteractiveHtml) {
        const htmlContent = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/</g, "&lt;")}</title>
  <style>
    body { margin: 0; padding: 32px; background: #0b0d12; color: #f8fafc; font-family: system-ui, sans-serif; }
    .card { max-width: 1100px; margin: 0 auto; background: #141720; border: 1px solid rgba(255,255,255,0.1); border-radius: 18px; padding: 24px; overflow: auto; }
    h1 { font-size: 20px; margin: 0 0 18px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title.replace(/</g, "&lt;")}</h1>
    <pre class="mermaid">${mermaidCode.replace(/</g, "&lt;")}</pre>
  </div>
  <script type="module">
    import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
    mermaid.initialize({ startOnLoad: true, theme: 'dark' });
  </script>
</body>
</html>`;
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "diagrama";
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: `${slug}.html`,
          mimeType: "text/html;charset=utf-8",
          language: "html",
          content: htmlContent,
          isBinary: false,
          sizeBytes: Buffer.byteLength(htmlContent, "utf8")
        });
        registerSavedFile(saved);
        savedId = saved.id;
        savedFilename = saved.filename;
      }
      ctx.onToolEvent?.({ toolName, label, status: "completed", detail: title });
      return {
        ok: true,
        data: {
          title,
          mermaidBlock: `\`\`\`mermaid
${mermaidCode}
\`\`\``,
          ...savedId ? { fileId: savedId, filename: savedFilename, downloadUrl: `/api/files/${savedId}/download` } : {}
        }
      };
    }
    if (toolName === "create_prompt_pack") {
      const title = String(rawArgs.title || "Prompt Profissional").trim();
      const targetAi = String(rawArgs.targetAi || "Universal").trim();
      const promptContent = String(rawArgs.promptContent || "").trim();
      if (!promptContent) throw new Error("Conte\xFAdo do prompt vazio.");
      let savedInfo = {};
      if (rawArgs.saveFile !== false) {
        const mdBody = `# ${title}

**IA de Destino:** ${targetAi}

\`\`\`prompt
${promptContent}
\`\`\`
`;
        const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "prompt_kash";
        const docRes = await generateRealDocument({
          format: "md",
          filename: `${slug}.md`,
          title,
          content: mdBody
        });
        const saved = await persistWorkspaceRecord({
          userId: ctx.userId,
          conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
          projectName: ctx.projectTitle,
          filename: docRes.filename,
          mimeType: docRes.mimeType,
          language: "markdown",
          content: docRes.storedContent,
          isBinary: false,
          sizeBytes: docRes.sizeBytes
        });
        registerSavedFile(saved);
        savedInfo = {
          fileId: saved.id,
          filename: saved.filename,
          downloadUrl: `/api/files/${saved.id}/download`
        };
      }
      ctx.onToolEvent?.({ toolName, label, status: "completed", detail: title });
      return {
        ok: true,
        data: { title, targetAi, promptContent, ...savedInfo }
      };
    }
    if (toolName === "create_project_plan") {
      const projectTitle = String(rawArgs.projectTitle || "Plano de Projeto").trim();
      const exportFormat = ["xlsx", "md", "pdf"].includes(
        String(rawArgs.exportFormat || "").toLowerCase()
      ) ? String(rawArgs.exportFormat).toLowerCase() : "xlsx";
      const tasks = Array.isArray(rawArgs.tasks) ? rawArgs.tasks : [];
      const slug = projectTitle.toLowerCase().replace(/[^a-z0-9]+/g, "_") || "plano_projeto";
      const rows = tasks.map((t) => [
        t.fase || "Geral",
        t.tarefa || "",
        t.prioridade || "M\xE9dia",
        t.prazo || "A definir",
        t.status || "Pendente"
      ]);
      const docRes = await generateRealDocument({
        format: exportFormat,
        filename: `${slug}.${exportFormat}`,
        title: projectTitle,
        subtitle: `Plano estruturado com ${tasks.length} tarefas`,
        sheets: [
          {
            name: "Cronograma",
            columns: ["Fase", "Tarefa", "Prioridade", "Prazo", "Status"],
            rows
          }
        ],
        sections: [
          {
            heading: "Lista de Tarefas e Entregas",
            table: {
              headers: ["Fase", "Tarefa", "Prioridade", "Prazo", "Status"],
              rows
            }
          }
        ]
      });
      const saved = await persistWorkspaceRecord({
        userId: ctx.userId,
        conversationId: ctx.conversationId > 0 ? ctx.conversationId : null,
        projectName: projectTitle,
        filename: docRes.filename,
        mimeType: docRes.mimeType,
        language: docRes.language,
        content: docRes.storedContent,
        isBinary: docRes.isBinary,
        sizeBytes: docRes.sizeBytes
      });
      registerSavedFile(saved);
      ctx.onToolEvent?.({
        toolName,
        label,
        status: "completed",
        detail: saved.filename
      });
      return {
        ok: true,
        data: {
          projectTitle,
          taskCount: tasks.length,
          fileId: saved.id,
          filename: saved.filename,
          downloadUrl: `/api/files/${saved.id}/download`
        }
      };
    }
    if (toolName === "call_integration") {
      const action = String(rawArgs.action || "list");
      const userIntegrations = await db.select({
        id: integrations.id,
        name: integrations.name,
        providerType: integrations.providerType,
        endpointUrl: integrations.endpointUrl,
        httpMethod: integrations.httpMethod,
        description: integrations.description,
        active: integrations.active,
        lastStatus: integrations.lastStatus
      }).from(integrations).where(eq5(integrations.userId, ctx.userId)).orderBy(desc3(integrations.updatedAt));
      if (action === "list") {
        ctx.onToolEvent?.({
          toolName,
          label,
          status: "completed",
          detail: `${userIntegrations.length} integra\xE7\xE3o(\xF5es)`
        });
        return { ok: true, data: { integrations: userIntegrations } };
      }
      const autoAccess = await checkUserFeatureAccess(ctx.userId, "automations");
      if (!autoAccess.allowed) {
        return denyToolAccess(autoAccess.reason || "Execu\xE7\xE3o de integra\xE7\xF5es requer o plano KASH ULTRA.", autoAccess.requiredPlan);
      }
      const targetId = typeof rawArgs.integrationId === "number" ? rawArgs.integrationId : void 0;
      const nameQuery = typeof rawArgs.integrationName === "string" ? rawArgs.integrationName.toLowerCase().trim() : "";
      const target = (targetId ? userIntegrations.find((i) => i.id === targetId) : void 0) || (nameQuery ? userIntegrations.find((i) => i.name.toLowerCase().includes(nameQuery)) : void 0);
      if (!target) {
        throw new Error("Integra\xE7\xE3o KASH Connect n\xE3o encontrada para este usu\xE1rio.");
      }
      let parsedPayload = void 0;
      if (typeof rawArgs.payloadJson === "string" && rawArgs.payloadJson.trim()) {
        try {
          parsedPayload = JSON.parse(rawArgs.payloadJson);
        } catch {
          parsedPayload = rawArgs.payloadJson;
        }
      }
      let queryParams = rawArgs.queryParams && typeof rawArgs.queryParams === "object" ? rawArgs.queryParams : void 0;
      if (!queryParams && typeof rawArgs.queryParamsJson === "string" && rawArgs.queryParamsJson.trim()) {
        try {
          const parsedQp = JSON.parse(rawArgs.queryParamsJson);
          if (parsedQp && typeof parsedQp === "object" && !Array.isArray(parsedQp)) {
            queryParams = Object.fromEntries(
              Object.entries(parsedQp).map(([k, v]) => [k, String(v ?? "")])
            );
          }
        } catch {
          queryParams = void 0;
        }
      }
      const execRes = await executeIntegrationRequest({
        integrationId: target.id,
        userId: ctx.userId,
        payload: parsedPayload,
        queryParams
      });
      ctx.onToolEvent?.({
        toolName,
        label,
        status: execRes.ok ? "completed" : "error",
        detail: `${target.name} \xB7 ${execRes.statusText}`
      });
      return { ok: execRes.ok, data: { integration: target.name, ...execRes } };
    }
    throw new Error(`Ferramenta desconhecida: ${toolName}`);
  } catch (err) {
    if (ctx.signal?.aborted || err instanceof Error && err.name === "AbortError") {
      ctx.onToolEvent?.({ toolName, label, status: "error", detail: "Interrompido" });
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    logToolAudit({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      modelId: ctx.modelId,
      toolName,
      status: "error",
      durationMs: Date.now() - startedAt,
      detail: message
    });
    ctx.onToolEvent?.({ toolName, label, status: "error", detail: message });
    return { ok: false, data: { error: message } };
  }
}

// src/lib/aiProviders.ts
var UNIVERSAL_MODELS = [
  {
    id: "gemini-4-hydrogen",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel2.LOW,
    label: "Gemini 4 Flash (Equilibrado)",
    description: "Gemini 4 \xE1gil com busca web nativa, multimodal e ferramentas universais.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "gemini-4-hydrogen-thinking",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel2.HIGH,
    label: "Gemini 4 \xB7 Racioc\xEDnio Profundo",
    description: "Pensamento avan\xE7ado (HIGH) para engenharia, c\xF3digo complexo e an\xE1lise longa.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "gemini-4-hydrogen-xhigh",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel2.XHIGH,
    label: "Gemini 4 \xB7 Racioc\xEDnio M\xE1ximo",
    description: "Pensamento m\xE1ximo (XHIGH) para arquitetura avan\xE7ada, pesquisa e problemas complexos.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "gemini-4-hydrogen-fast",
    apiModel: "gemini-4-hydrogen",
    provider: "gemini",
    thinkingLevel: ThinkingLevel2.LOW,
    label: "Gemini 4 \xB7 Resposta \xC1gil",
    description: "Baixa lat\xEAncia com acesso completo \xE0s ferramentas da KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "gemini-3.1-flash-lite",
    apiModel: "gemini-3.1-flash-lite",
    provider: "gemini",
    thinkingLevel: ThinkingLevel2.MINIMAL,
    label: "Gemini 3.1 Flash Lite",
    description: "Respostas instant\xE2neas com ferramentas integradas.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "anthropic/claude-haiku-5-5",
    apiModel: "claude-haiku-5-5",
    provider: "anthropic",
    label: "Claude Haiku",
    description: "Claude r\xE1pido conectado \xE0s ferramentas KASH IA (at\xE9 15 usos/dia no plano Free).",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "anthropic/claude-sonnet-5-5",
    apiModel: "claude-sonnet-5-5",
    provider: "anthropic",
    label: "Claude Sonnet",
    description: "Anthropic Claude para c\xF3digo e textos conectado \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "anthropic/claude-opus-5-5",
    apiModel: "claude-opus-5-5",
    provider: "anthropic",
    label: "Claude Opus",
    description: "Claude topo de linha para engenharia avan\xE7ada e an\xE1lise profunda.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openai/gpt-4o-mini",
    apiModel: "gpt-4o-mini",
    provider: "openai",
    label: "OpenAI GPT-4o Mini",
    description: "Modelo OpenAI \xE1gil conectado \xE0 Central de Ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openai/gpt-4.1-mini",
    apiModel: "gpt-4.1-mini",
    provider: "openai",
    label: "OpenAI GPT-4.1 Mini",
    description: "OpenAI de nova gera\xE7\xE3o \xE1gil e preciso para programa\xE7\xE3o e tarefas di\xE1rias.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openai/gpt-4o",
    apiModel: "gpt-4o",
    provider: "openai",
    label: "OpenAI GPT-4o",
    description: "Modelo OpenAI multimodal conectado \xE0 Central de Ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openai/gpt-4.1",
    apiModel: "gpt-4.1",
    provider: "openai",
    label: "OpenAI GPT-4.1",
    description: "OpenAI topo para racioc\xEDnio complexo, arquitetura e documentos extensos.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "groq/auto",
    apiModel: "auto",
    provider: "groq",
    label: "Groq Llama / Qwen (Autom\xE1tico)",
    description: "Infer\xEAncia ultrarr\xE1pida via Groq conectada \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    apiModel: "llama-3.3-70b-versatile",
    provider: "groq",
    label: "Llama 3.3 70B \xB7 Groq",
    description: "Meta Llama 3.3 70B vers\xE1til com respostas r\xE1pidas via Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "groq/llama-3.1-8b-instant",
    apiModel: "llama-3.1-8b-instant",
    provider: "groq",
    label: "Llama 3.1 8B Instant \xB7 Groq",
    description: "Respostas quase instant\xE2neas para conversas leves e rascunhos r\xE1pidos.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "groq/qwen-3-32b",
    apiModel: "qwen/qwen3-32b",
    provider: "groq",
    label: "Qwen 3 32B \xB7 Groq",
    description: "Alibaba Qwen 3 32B forte em c\xF3digo, l\xF3gica e portugu\xEAs via Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "groq/gpt-oss-120b",
    apiModel: "openai/gpt-oss-120b",
    provider: "groq",
    label: "GPT-OSS 120B \xB7 Groq Pro",
    description: "Modelo aberto 120B de alta capacidade com infer\xEAncia acelerada no Groq.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/free",
    apiModel: "openrouter/free",
    provider: "openrouter",
    label: "OpenRouter Free (Autom\xE1tico)",
    description: "Roteamento gratuito OpenRouter com ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "openrouter/gemma-4-31b",
    apiModel: "google/gemma-4-31b-it:free",
    provider: "openrouter",
    label: "Gemma 4 31B \xB7 OpenRouter",
    description: "Google Gemma 4 31B gratuito para escrita, c\xF3digo e multimodal.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "padrao"
  },
  {
    id: "openrouter/gemma-4-26b",
    apiModel: "google/gemma-4-26b-a4b-it:free",
    provider: "openrouter",
    label: "Gemma 4 26B \xB7 OpenRouter",
    description: "Google Gemma 4 26B MoE leve e \xE1gil no plano gratuito.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "rapido"
  },
  {
    id: "openrouter/nemotron-3-nano",
    apiModel: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    provider: "openrouter",
    label: "Nemotron 3 Nano \xB7 Racioc\xEDnio",
    description: "NVIDIA Nemotron 3 Nano com racioc\xEDnio estruturado gratuito.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3-ultra",
    apiModel: "nvidia/nemotron-3-ultra-550b-a55b:free",
    provider: "openrouter",
    label: "Nemotron 3 Ultra 550B \xB7 Pro",
    description: "NVIDIA Nemotron 3 Ultra 550B para racioc\xEDnio complexo e tarefas avan\xE7adas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3.5-super-vl",
    apiModel: "nvidia/nemotron-3.5-super-vl:free",
    provider: "openrouter",
    label: "Nemotron 3.5 Super VL \xB7 Pro",
    description: "NVIDIA Nemotron 3.5 Super multimodal (texto, imagem e v\xEDdeo) com contexto de 1M tokens.",
    supportsSearch: true,
    supportsMultimodal: true,
    tier: "raciocinio"
  },
  {
    id: "openrouter/nemotron-3.5-lightning",
    apiModel: "nvidia/nemotron-3.5-lightning:free",
    provider: "openrouter",
    label: "Nemotron 3.5 Lightning \xB7 \xC1gil",
    description: "NVIDIA Nemotron 3.5 Lightning gratuito ultrarr\xE1pido com janela de 1M tokens.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "openrouter/ernie-5.5-flash",
    apiModel: "baidu/ernie-5.5-flash-preview:free",
    provider: "openrouter",
    label: "ERNIE 5.5 Flash \xB7 OpenRouter",
    description: "Baidu ERNIE 5.5 Flash gratuito com janela estendida de 1M tokens e uso com ferramentas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "openrouter/flint-v1",
    apiModel: "recursive/flint-v1.0:free",
    provider: "openrouter",
    label: "Recursive Flint v1.0 \xB7 OpenRouter",
    description: "Recursive Flint v1.0 gratuito focado em racioc\xEDnio estruturado e resolu\xE7\xE3o de tarefas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "openrouter/lfm-3-1.7b",
    apiModel: "liquid/lfm-3-1.7b:free",
    provider: "openrouter",
    label: "Liquid LFM-3 \xB7 Instant\xE2neo",
    description: "LiquidAI LFM-3 compacto e instant\xE2neo para tarefas diretas no plano gratuito.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "cohere/auto",
    apiModel: "auto",
    provider: "cohere",
    label: "Cohere Command (Autom\xE1tico)",
    description: "Modelo Command da Cohere conectado \xE0s ferramentas KASH IA.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "padrao"
  },
  {
    id: "cohere/command-r7b",
    apiModel: "command-r7b-12-2024",
    provider: "cohere",
    label: "Cohere Command R7B \xB7 \xC1gil",
    description: "Cohere compacto e r\xE1pido para respostas diretas e uso com ferramentas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "rapido"
  },
  {
    id: "cohere/command-a",
    apiModel: "command-a-03-2025",
    provider: "cohere",
    label: "Cohere Command A \xB7 Pro",
    description: "Modelo corporativo Cohere Command A de alta precis\xE3o e qualidade textual.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  },
  {
    id: "cohere/command-a-reasoning",
    apiModel: "command-a-reasoning-08-2025",
    provider: "cohere",
    label: "Cohere Command A Reasoning \xB7 Ultra",
    description: "Cohere Command A focado em racioc\xEDnio profundo e an\xE1lises complexas.",
    supportsSearch: true,
    supportsMultimodal: false,
    tier: "raciocinio"
  }
];
function sanitizeApiKey(raw) {
  if (!raw) return "";
  return raw.trim().replace(/^['"`]+|['"`]+$/g, "").replace(/^Bearer\s+/i, "").trim();
}
async function safeReadJsonResponse(res) {
  try {
    const raw = await res.text();
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("<")) return null;
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}
var providerHealthMap = /* @__PURE__ */ new Map();
var modelHealthMap = /* @__PURE__ */ new Map();
var fallbackRotationCursor = 0;
function getProviderRawKey(provider) {
  if (provider === "gemini") return sanitizeApiKey(process.env.GEMINI_API_KEY);
  if (provider === "openai") return sanitizeApiKey(process.env.OPENAI_API_KEY);
  if (provider === "anthropic") return sanitizeApiKey(process.env.ANTHROPIC_API_KEY);
  if (provider === "groq") return sanitizeApiKey(process.env.GROQ_API_KEY);
  if (provider === "openrouter") return sanitizeApiKey(process.env.OPENROUTER_API_KEY);
  if (provider === "cohere") return sanitizeApiKey(process.env.COHERE_API_KEY);
  return "";
}
function getKeyFingerprint(key) {
  if (!key) return "";
  return `${key.slice(0, 6)}:${key.length}:${key.slice(-4)}`;
}
function isProviderConfigured(provider) {
  return Boolean(getProviderRawKey(provider));
}
function extractModelFromErrorMessage(raw) {
  const backtickMatch = raw.match(/for model [`'""]([a-zA-Z0-9._:/-]+)[`'""]/i);
  if (backtickMatch?.[1]) return backtickMatch[1];
  return null;
}
function parseGroqRetryWaitMs(raw) {
  const msMatch = raw.match(/try again in\s+(\d+(?:\.\d+)?)\s*ms/i);
  if (msMatch?.[1]) {
    return Math.ceil(Number(msMatch[1]));
  }
  const secMatch = raw.match(/(?:try again in|retry\s*(?:in|after)?)\s*(\d+(?:\.\d+)?)\s*s/i);
  if (secMatch?.[1]) {
    return Math.ceil(Number(secMatch[1]) * 1e3);
  }
  return 0;
}
function classifyProviderFailure(err) {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  if (/\b(401|403)\b/.test(lower) || lower.includes("unauthorized") || lower.includes("invalid api key") || lower.includes("api_key_invalid") || lower.includes("permission_denied") || lower.includes("authentication") || lower.includes("invalid x-api-key")) {
    return {
      status: "auth_invalid",
      cooldownMs: 10 * 60 * 1e3,
      summary: raw.slice(0, 180),
      isProviderWide: true
    };
  }
  if (/\b429\b/.test(lower) || lower.includes("resource_exhausted") || lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("capacity exceeded") || lower.includes("quota")) {
    const parsedMs = parseGroqRetryWaitMs(raw);
    const isDailyCap = lower.includes("tokens per day") || lower.includes("tpd") || lower.includes("daily");
    const defaultMs = isDailyCap ? 12e4 : 3e4;
    const cooldownMs = Math.min(18e4, Math.max(15e3, parsedMs || defaultMs));
    return {
      status: "rate_limited",
      cooldownMs,
      summary: raw.slice(0, 180),
      isProviderWide: lower.includes("organization") && lower.includes("quota") && !extractModelFromErrorMessage(raw)
    };
  }
  return {
    status: "error",
    cooldownMs: 25e3,
    summary: raw.slice(0, 180),
    isProviderWide: false
  };
}
function getProviderHealth(provider) {
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const now = Date.now();
  const existing = providerHealthMap.get(provider);
  if (!existing || existing.keyFingerprint !== fp) {
    const fresh = {
      status: "healthy",
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastCheckedAt: now,
      lastSuccessAt: 0,
      keyFingerprint: fp,
      lastError: ""
    };
    providerHealthMap.set(provider, fresh);
    return fresh;
  }
  if (existing.status !== "healthy" && existing.cooldownUntil > 0 && now >= existing.cooldownUntil) {
    const recovered = {
      ...existing,
      status: "healthy",
      cooldownUntil: 0,
      lastCheckedAt: now
    };
    providerHealthMap.set(provider, recovered);
    return recovered;
  }
  return existing;
}
function getModelHealth(provider, apiModel) {
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const key = `${provider}:${apiModel}`;
  const now = Date.now();
  const existing = modelHealthMap.get(key);
  if (!existing || existing.keyFingerprint !== fp) {
    const fresh = {
      status: "healthy",
      cooldownUntil: 0,
      consecutiveFailures: 0,
      lastCheckedAt: now,
      lastSuccessAt: 0,
      keyFingerprint: fp,
      lastError: ""
    };
    modelHealthMap.set(key, fresh);
    return fresh;
  }
  if (existing.status !== "healthy" && existing.cooldownUntil > 0 && now >= existing.cooldownUntil) {
    const recovered = {
      ...existing,
      status: "healthy",
      cooldownUntil: 0,
      lastCheckedAt: now
    };
    modelHealthMap.set(key, recovered);
    return recovered;
  }
  return existing;
}
function getEffectiveCandidateHealth(provider, apiModel) {
  const prov = getProviderHealth(provider);
  if (prov.status === "auth_invalid" || !apiModel || apiModel === "auto") {
    return prov;
  }
  const mod = getModelHealth(provider, apiModel);
  if (mod.status !== "healthy") return mod;
  return prov;
}
function recordProviderSuccess(provider, apiModel) {
  const now = Date.now();
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const healthyRec = {
    status: "healthy",
    cooldownUntil: 0,
    consecutiveFailures: 0,
    lastCheckedAt: now,
    lastSuccessAt: now,
    keyFingerprint: fp,
    lastError: ""
  };
  providerHealthMap.set(provider, healthyRec);
  if (apiModel && apiModel !== "auto") {
    modelHealthMap.set(`${provider}:${apiModel}`, healthyRec);
  }
}
function recordProviderFailure(provider, err, apiModel) {
  const now = Date.now();
  const fp = getKeyFingerprint(getProviderRawKey(provider));
  const classified = classifyProviderFailure(err);
  const rawErr = err instanceof Error ? err.message : String(err);
  const detectedModel = extractModelFromErrorMessage(rawErr);
  const targetModel = detectedModel || (apiModel && apiModel !== "auto" ? apiModel : "");
  if (classified.status === "auth_invalid" || classified.isProviderWide || !targetModel) {
    const prev = getProviderHealth(provider);
    const failures2 = prev.consecutiveFailures + 1;
    const multiplier2 = classified.status === "auth_invalid" ? 1 : Math.min(3, failures2);
    const cooldownMs2 = Math.min(
      classified.status === "auth_invalid" ? 10 * 60 * 1e3 : 18e4,
      classified.cooldownMs * multiplier2
    );
    providerHealthMap.set(provider, {
      status: classified.status,
      cooldownUntil: now + cooldownMs2,
      consecutiveFailures: failures2,
      lastCheckedAt: now,
      lastSuccessAt: prev.lastSuccessAt,
      keyFingerprint: fp,
      lastError: classified.summary
    });
    if (classified.status === "auth_invalid") {
      console.warn(
        `[AI Availability] ${provider} -> ${classified.status} (cooldown ${Math.round(
          cooldownMs2 / 1e3
        )}s, falhas=${failures2}): ${classified.summary}`
      );
    } else {
      console.info(
        `[AI Availability] ${provider} -> ${classified.status} (cooldown ${Math.round(
          cooldownMs2 / 1e3
        )}s, falhas=${failures2}): ${classified.summary}`
      );
    }
    return;
  }
  const modKey = `${provider}:${targetModel}`;
  const prevMod = getModelHealth(provider, targetModel);
  const failures = prevMod.consecutiveFailures + 1;
  const multiplier = Math.min(3, failures);
  const cooldownMs = Math.min(18e4, classified.cooldownMs * multiplier);
  modelHealthMap.set(modKey, {
    status: classified.status,
    cooldownUntil: now + cooldownMs,
    consecutiveFailures: failures,
    lastCheckedAt: now,
    lastSuccessAt: prevMod.lastSuccessAt,
    keyFingerprint: fp,
    lastError: classified.summary
  });
  console.info(
    `[AI Availability] ${provider}/${targetModel} -> ${classified.status} (cooldown ${Math.round(
      cooldownMs / 1e3
    )}s, falhas=${failures}): ${classified.summary}`
  );
}
var lastBackgroundProbeAt = 0;
var probeInFlight = null;
var PROBE_TTL_MS = 5 * 60 * 1e3;
async function probeSingleProvider(provider) {
  const key = getProviderRawKey(provider);
  if (!key) return;
  try {
    let res;
    if (provider === "gemini") {
      res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
        headers: { "x-goog-api-key": key },
        signal: AbortSignal.timeout(4500)
      });
    } else if (provider === "anthropic") {
      res = await fetch("https://api.anthropic.com/v1/models", {
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
        signal: AbortSignal.timeout(4500)
      });
    } else if (provider === "groq") {
      res = await fetch("https://api.groq.com/openai/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500)
      });
    } else if (provider === "cohere") {
      res = await fetch("https://api.cohere.com/compatibility/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500)
      });
    } else if (provider === "openrouter") {
      res = await fetch("https://openrouter.ai/api/v1/auth/key", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500)
      });
    } else {
      res = await fetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(4500)
      });
    }
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      recordProviderFailure(provider, new Error(`${provider.toUpperCase()} HTTP ${res.status}`));
      return;
    }
    if (res.ok) {
      const existing = providerHealthMap.get(provider);
      if (!existing || existing.status === "auth_invalid" || existing.status === "healthy") {
        recordProviderSuccess(provider);
      }
    }
  } catch {
  }
}
function triggerProviderAvailabilityProbe(force = false) {
  const now = Date.now();
  if (!force && (probeInFlight || now - lastBackgroundProbeAt < PROBE_TTL_MS)) {
    return;
  }
  lastBackgroundProbeAt = now;
  const all = ["gemini", "anthropic", "openai", "groq", "openrouter", "cohere"];
  probeInFlight = Promise.allSettled(
    all.filter((p) => isProviderConfigured(p)).map((p) => probeSingleProvider(p))
  ).then(() => void 0).finally(() => {
    probeInFlight = null;
  });
}
function getModelsWithAvailability(allowedFeatures) {
  triggerProviderAvailabilityProbe(false);
  return UNIVERSAL_MODELS.filter((m) => {
    if (!allowedFeatures) return true;
    const reqFeature = getModelRequiredFeature(m.id);
    return !reqFeature || allowedFeatures.includes(reqFeature);
  }).map((m) => {
    const reqFeature = getModelRequiredFeature(m.id);
    const configured = isProviderConfigured(m.provider);
    const health = configured ? getProviderHealth(m.provider) : null;
    return {
      ...m,
      available: configured && health?.status !== "auth_invalid",
      requiredPlan: reqFeature ? requiredPlanForFeature(reqFeature) : "free"
    };
  });
}
var LEGACY_MODEL_ALIASES = {
  "anthropic/claude-3-5-haiku-latest": "anthropic/claude-haiku-5-5",
  "anthropic/claude-sonnet-4-5": "anthropic/claude-sonnet-5-5"
};
function resolveUniversalModel(requested) {
  const mappedId = requested ? LEGACY_MODEL_ALIASES[requested] || requested : void 0;
  return UNIVERSAL_MODELS.find((m) => m.id === mappedId) ?? UNIVERSAL_MODELS[0];
}
function resolveUniversalModelForFeatures(requested, allowedFeatures) {
  const candidate = resolveUniversalModel(requested);
  const reqFeature = getModelRequiredFeature(candidate.id);
  if (!reqFeature || allowedFeatures.includes(reqFeature)) {
    return candidate;
  }
  return UNIVERSAL_MODELS[0];
}
function extractOpenAITextDelta(deltaContent) {
  if (typeof deltaContent === "string") return deltaContent;
  if (!Array.isArray(deltaContent)) return "";
  let text2 = "";
  for (const part of deltaContent) {
    if (!part || typeof part !== "object") continue;
    const item = part;
    if (item.type === "thinking") continue;
    if (typeof item.text === "string" && item.text) {
      text2 += item.text;
    }
  }
  return text2;
}
function makeFallbackToolCallId(round, idx) {
  return `ksh${round}x${idx}00000`.replace(/[^a-zA-Z0-9]/g, "0").slice(0, 9);
}
function mergeOpenAIContent(prev, next) {
  const toParts = (c) => {
    if (Array.isArray(c)) return c;
    const txt = typeof c === "string" ? c.trim() : "";
    return txt ? [{ type: "text", text: txt }] : [];
  };
  if (typeof prev === "string" && typeof next === "string") {
    const a = prev.trim();
    const b = next.trim();
    if (a && b) return `${a}

${b}`;
    return a || b || " ";
  }
  const combined = [...toParts(prev), ...toParts(next)];
  return combined.length ? combined : " ";
}
function formatOpenAICompatibleMessages(params) {
  const recentHistory = params.history.slice(-18);
  const total = recentHistory.length;
  const msgs = [
    { role: "system", content: params.systemInstruction || "Voc\xEA \xE9 a KASH IA." }
  ];
  const pushMessage = (role, content) => {
    const normalizedContent = typeof content === "string" ? content.trim() ? content : " " : content;
    if (params.mergeConsecutiveRoles && msgs.length > 1) {
      const last = msgs[msgs.length - 1];
      if (last.role === role) {
        last.content = mergeOpenAIContent(last.content, normalizedContent);
        return;
      }
    }
    msgs.push({ role, content: normalizedContent });
  };
  recentHistory.forEach((msg, index2) => {
    const role = msg.role === "assistant" ? "assistant" : "user";
    const isRecentTurn = index2 >= total - 2;
    if (role === "assistant" || !msg.attachments?.length) {
      pushMessage(role, msg.content || " ");
      return;
    }
    if (!isRecentTurn) {
      const names = msg.attachments.map((a) => a.name).join(", ");
      pushMessage("user", `[Anexos anteriores: ${names}]
${msg.content || ""}`.trim());
      return;
    }
    const parts = [];
    for (const att of msg.attachments) {
      if (att.textPreview) {
        parts.push({
          type: "text",
          text: `[Conte\xFAdo extra\xEDdo do anexo ${att.name}]:
${att.textPreview.slice(0, 26e3)}`
        });
      }
      if (params.allowImages && att.dataBase64 && att.mimeType?.startsWith("image/")) {
        parts.push({
          type: "image_url",
          image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` }
        });
      } else if (!att.textPreview) {
        parts.push({
          type: "text",
          text: `[Anexo enviado: ${att.name} (${att.mimeType || "arquivo"})]`
        });
      }
    }
    if (msg.content) {
      parts.push({ type: "text", text: msg.content });
    }
    pushMessage(
      "user",
      parts.length === 0 ? " " : parts.length === 1 && parts[0].type === "text" ? parts[0].text : parts
    );
  });
  if (params.mergeConsecutiveRoles && msgs.length > 2 && msgs[msgs.length - 1].role === "assistant") {
    msgs.pop();
  }
  return msgs;
}
var groqModelsListCache = {
  keyPrefix: "",
  fetchedAt: 0,
  ids: []
};
async function getGroqAvailableModelIds(apiKey) {
  const prefix = apiKey.slice(0, 12);
  if (groqModelsListCache.keyPrefix === prefix && Date.now() - groqModelsListCache.fetchedAt < 5 * 60 * 1e3 && groqModelsListCache.ids.length > 0) {
    return groqModelsListCache.ids;
  }
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5e3)
    });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`GROQ HTTP ${res.status}`);
    }
    if (res.ok) {
      const json = await safeReadJsonResponse(res);
      const ids = (json?.data || []).filter((m) => m.id && m.active !== false).map((m) => m.id).filter((id) => {
        const l = id.toLowerCase();
        return !l.includes("whisper") && !l.includes("tts") && !l.includes("guard") && !l.includes("safeguard") && !l.includes("orpheus");
      });
      if (ids.length > 0) {
        groqModelsListCache.keyPrefix = prefix;
        groqModelsListCache.fetchedAt = Date.now();
        groqModelsListCache.ids = ids;
        return ids;
      }
    }
  } catch (err) {
    if (err instanceof Error && /^GROQ HTTP (401|403)/.test(err.message)) {
      throw err;
    }
  }
  return [];
}
async function resolveGroqModelName(apiKey, excludeModels) {
  const ids = await getGroqAvailableModelIds(apiKey);
  const preferred = [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "qwen/qwen3-32b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b"
  ];
  const pool2 = ids.length > 0 ? ids : preferred;
  const ordered = [
    ...preferred.filter((p) => pool2.includes(p)),
    ...pool2.filter((id) => !preferred.includes(id))
  ].filter((id) => !excludeModels?.has(id));
  const healthyCandidate = ordered.find(
    (id) => getModelHealth("groq", id).status === "healthy"
  );
  if (healthyCandidate) return healthyCandidate;
  if (ordered.length > 0) return ordered[0];
  return "llama-3.3-70b-versatile";
}
var anthropicModelsCache = {
  keyPrefix: "",
  fetchedAt: 0,
  ids: []
};
async function resolveAnthropicModelName(apiKey, preferred) {
  const prefix = apiKey.slice(0, 12);
  let ids = [];
  if (anthropicModelsCache.keyPrefix === prefix && Date.now() - anthropicModelsCache.fetchedAt < 5 * 60 * 1e3 && anthropicModelsCache.ids.length > 0) {
    ids = anthropicModelsCache.ids;
  } else {
    try {
      const res = await fetch("https://api.anthropic.com/v1/models", {
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        signal: AbortSignal.timeout(5e3)
      });
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        throw new Error(`ANTHROPIC HTTP ${res.status}`);
      }
      if (res.ok) {
        const json = await safeReadJsonResponse(res);
        ids = (json?.data || []).map((m) => m.id || "").filter((id) => id.toLowerCase().includes("claude"));
        if (ids.length > 0) {
          anthropicModelsCache.keyPrefix = prefix;
          anthropicModelsCache.fetchedAt = Date.now();
          anthropicModelsCache.ids = ids;
        }
      }
    } catch (err) {
      if (err instanceof Error && /^ANTHROPIC HTTP (401|403|429)/.test(err.message)) {
        throw err;
      }
    }
  }
  if (ids.length === 0 || ids.includes(preferred)) {
    return preferred;
  }
  const isHaiku = preferred.toLowerCase().includes("haiku");
  const candidates = isHaiku ? [
    "claude-haiku-5-5",
    "claude-haiku-4-5-20251001",
    "claude-haiku-4-5",
    "claude-3-5-haiku-20241022",
    ...ids.filter((id) => id.toLowerCase().includes("haiku")),
    ...ids
  ] : [
    "claude-sonnet-5-5",
    "claude-sonnet-4-6",
    "claude-sonnet-4-5-20250929",
    "claude-sonnet-4-5",
    "claude-opus-5-5",
    ...ids.filter((id) => id.toLowerCase().includes("sonnet")),
    ...ids
  ];
  for (const candidate of candidates) {
    if (ids.includes(candidate)) return candidate;
  }
  return ids[0] || preferred;
}
var cohereModelCache = {
  keyPrefix: "",
  fetchedAt: 0,
  model: ""
};
async function resolveCohereModelName(apiKey) {
  const prefix = apiKey.slice(0, 12);
  if (cohereModelCache.keyPrefix === prefix && Date.now() - cohereModelCache.fetchedAt < 5 * 60 * 1e3 && cohereModelCache.model) {
    return cohereModelCache.model;
  }
  try {
    const res = await fetch("https://api.cohere.com/compatibility/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5e3)
    });
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      throw new Error(`COHERE HTTP ${res.status}`);
    }
    if (res.ok) {
      const json = await safeReadJsonResponse(res);
      const ids = (json?.data || []).map((m) => m.id || "").filter((id) => {
        const l = id.toLowerCase();
        return Boolean(l) && l.includes("command") && !l.includes("embed") && !l.includes("rerank") && !l.includes("classify");
      });
      const preferred = [
        "command-a-plus-05-2026",
        "command-a-03-2025",
        "command-a-reasoning-08-2025",
        "command-r-plus-08-2024",
        "command-r-08-2024",
        "command-r7b-12-2024"
      ];
      let picked = "";
      for (const p of preferred) {
        if (ids.includes(p)) {
          picked = p;
          break;
        }
      }
      if (!picked && ids.length > 0) {
        picked = ids[0];
      }
      if (picked) {
        cohereModelCache.keyPrefix = prefix;
        cohereModelCache.fetchedAt = Date.now();
        cohereModelCache.model = picked;
        return picked;
      }
    }
  } catch (err) {
    if (err instanceof Error && /^COHERE HTTP (401|403|429)/.test(err.message)) {
      throw err;
    }
  }
  return "command-a-03-2025";
}
function createStreamWatchdog(ctrl, providerLabel, connectMs = 25e3, idleMs = 35e3) {
  let timer = setTimeout(() => {
    ctrl.abort(new Error(`${providerLabel} timeout de conex\xE3o ap\xF3s ${Math.round(connectMs / 1e3)}s`));
  }, connectMs);
  return {
    touch() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        ctrl.abort(new Error(`${providerLabel} sem novos tokens h\xE1 ${Math.round(idleMs / 1e3)}s`));
      }, idleMs);
    },
    clear() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }
  };
}
async function runGeminiWithTools(params) {
  const contents = buildGeminiHistory(params.history.slice(-18));
  const declarations = params.disableTools ? [] : getGeminiFunctionDeclarations();
  const isGemini4 = params.apiModel.startsWith("gemini-4");
  const toolsList = [];
  if (!params.disableTools && declarations.length > 0) {
    toolsList.push({ functionDeclarations: declarations });
  }
  if (params.enableGoogleSearch && isGemini4) {
    toolsList.push({ googleSearch: {} });
  }
  let fullText = "";
  const MAX_ROUNDS = 6;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;
    const roundCtrl = new AbortController();
    const onParentAbort = () => roundCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) roundCtrl.abort(params.signal.reason);
      else params.signal.addEventListener("abort", onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(roundCtrl, `GEMINI (${params.apiModel})`, 25e3, 4e4);
    const roundParts = [];
    const functionCalls = [];
    let lastModelContent;
    try {
      const stream = await withRetry(
        () => ai.models.generateContentStream({
          model: params.apiModel,
          contents,
          config: {
            abortSignal: roundCtrl.signal,
            systemInstruction: params.systemInstruction,
            ...params.thinkingLevel ? { thinkingConfig: { thinkingLevel: params.thinkingLevel } } : {},
            ...toolsList.length > 0 ? {
              tools: toolsList
            } : {},
            ...params.enableGoogleSearch && isGemini4 ? { toolConfig: { includeServerSideToolInvocations: true } } : {}
          }
        }),
        2,
        roundCtrl.signal
      );
      for await (const chunk of stream) {
        watchdog.touch();
        if (params.signal?.aborted || roundCtrl.signal.aborted) break;
        const cand = chunk.candidates?.[0];
        if (cand?.content) {
          lastModelContent = cand.content;
          if (Array.isArray(cand.content.parts)) {
            for (const part of cand.content.parts) {
              roundParts.push(part);
            }
          }
        }
        if (chunk.text) {
          fullText += chunk.text;
          params.onChunk(chunk.text);
        }
        if (chunk.functionCalls?.length) {
          for (const fc of chunk.functionCalls) {
            functionCalls.push(fc);
          }
        }
        const chunkSources = extractGroundingSources(
          cand?.groundingMetadata?.groundingChunks
        );
        for (const s of chunkSources) {
          if (!params.toolCtx.collectedSources.has(s.uri)) {
            params.toolCtx.collectedSources.set(s.uri, s);
          }
        }
      }
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener("abort", onParentAbort);
    }
    if (params.signal?.aborted || functionCalls.length === 0) {
      break;
    }
    const modelTurnContent = roundParts.length > 0 ? { role: "model", parts: roundParts } : lastModelContent || {
      role: "model",
      parts: functionCalls.map((fc) => ({ functionCall: fc }))
    };
    contents.push(modelTurnContent);
    const responseParts = [];
    for (const fc of functionCalls) {
      if (!fc.name) continue;
      const args = fc.args && typeof fc.args === "object" ? fc.args : {};
      const result = await executeKashTool(fc.name, args, params.toolCtx);
      responseParts.push({
        functionResponse: {
          name: fc.name,
          ...fc.id ? { id: fc.id } : {},
          response: result.data
        }
      });
    }
    contents.push({ role: "user", parts: responseParts });
  }
  return fullText;
}
function estimateOpenAIMessageChars(msg) {
  const content = msg.content;
  if (typeof content === "string") return content.length;
  if (Array.isArray(content)) {
    let total = 0;
    for (const part of content) {
      if (part && typeof part === "object") {
        const p = part;
        if (typeof p.text === "string") total += p.text.length;
        else if (p.type === "image_url") total += 1500;
      }
    }
    return total;
  }
  return 100;
}
function compactOpenAIMessagesForBudget(inputMessages, maxTotalChars) {
  if (inputMessages.length <= 2) {
    return inputMessages.map((m) => {
      if (m.role === "system" && typeof m.content === "string" && m.content.length > Math.floor(maxTotalChars * 0.45)) {
        return { ...m, content: m.content.slice(0, Math.floor(maxTotalChars * 0.45)) };
      }
      return m;
    });
  }
  const cloned = inputMessages.map((m) => ({ ...m }));
  const sys = cloned[0]?.role === "system" ? cloned[0] : null;
  const tail = cloned[cloned.length - 1];
  const middle = cloned.slice(sys ? 1 : 0, cloned.length - 1);
  if (sys && typeof sys.content === "string" && sys.content.length > Math.floor(maxTotalChars * 0.35)) {
    sys.content = sys.content.slice(0, Math.floor(maxTotalChars * 0.35));
  }
  const measure = (arr) => arr.reduce((acc, m) => acc + estimateOpenAIMessageChars(m), 0);
  let current = [...sys ? [sys] : [], ...middle, tail];
  while (middle.length > 0 && measure(current) > maxTotalChars) {
    middle.shift();
    current = [...sys ? [sys] : [], ...middle, tail];
  }
  if (measure(current) > maxTotalChars && typeof tail.content === "string") {
    const budgetForTail = Math.max(1200, maxTotalChars - (sys ? estimateOpenAIMessageChars(sys) : 0));
    if (tail.content.length > budgetForTail) {
      tail.content = tail.content.slice(-budgetForTail);
    }
  }
  return current;
}
async function sleepWithAbort(ms, signal) {
  if (ms <= 0 || signal?.aborted) return;
  await new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
async function runOpenAICompatibleWithTools(params) {
  const mergeRoles = params.provider === "cohere";
  let useImages = params.allowImages;
  let messages2 = formatOpenAICompatibleMessages({
    systemInstruction: params.systemInstruction,
    history: params.history,
    allowImages: useImages,
    mergeConsecutiveRoles: mergeRoles
  });
  const isGroq = params.provider === "groq";
  if (isGroq) {
    messages2 = compactOpenAIMessagesForBudget(messages2, 12e3);
  }
  const tools = params.disableTools ? [] : getOpenAITools();
  let useTools = !params.disableTools && tools.length > 0;
  let maxTokens = isGroq ? params.disableTools ? 3072 : 2048 : params.disableTools ? 8192 : 4096;
  let fullText = "";
  const MAX_ROUNDS = 6;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;
    let res = null;
    let lastErrStatus = 0;
    let lastErrText = "";
    const streamCtrl = new AbortController();
    const onParentStreamAbort = () => streamCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) streamCtrl.abort(params.signal.reason);
      else params.signal.addEventListener("abort", onParentStreamAbort, { once: true });
    }
    const streamWatchdog = createStreamWatchdog(
      streamCtrl,
      params.provider.toUpperCase(),
      25e3,
      35e3
    );
    try {
      for (let retry = 0; retry < 3; retry++) {
        const payload = {
          model: params.model,
          messages: messages2,
          stream: true,
          temperature: params.disableTools ? 0.4 : 0.65,
          max_tokens: maxTokens,
          ...useTools ? { tools, tool_choice: "auto" } : {}
        };
        res = await fetch(params.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKeySafe(params.apiKey)}`,
            "Content-Type": "application/json",
            ...params.extraHeaders
          },
          body: JSON.stringify(payload),
          signal: streamCtrl.signal
        });
        if (res.ok && res.body) {
          const contentType = (res.headers.get("content-type") || "").toLowerCase();
          if (!contentType.includes("text/html")) {
            break;
          }
        }
        lastErrStatus = res.status;
        lastErrText = await res.text().catch(() => "");
        const trimmedErr = lastErrText.trim();
        const cleanErrSnippet = trimmedErr.startsWith("<") ? `Resposta HTML inesperada (HTTP ${lastErrStatus})` : trimmedErr.slice(0, 320);
        const isSchemaOrFormatErr = res.status === 400 || res.status === 422;
        if (isSchemaOrFormatErr && maxTokens > 2048 && /max_tokens/i.test(lastErrText)) {
          maxTokens = 2048;
          continue;
        }
        if (isSchemaOrFormatErr && useTools && (round === 0 || /tool_use_failed|tools|tool_choice/i.test(lastErrText))) {
          useTools = false;
          continue;
        }
        if (res.status === 429 && retry < 2 && !streamCtrl.signal.aborted) {
          const lowerErr = lastErrText.toLowerCase();
          const isDailyCap = lowerErr.includes("tokens per day") || lowerErr.includes("tpd");
          if (!isDailyCap) {
            const limitMatch = lastErrText.match(/Limit\s+(\d+)/i);
            const reqMatch = lastErrText.match(/Requested\s+(\d+)/i);
            const tpmLimit = limitMatch ? Number(limitMatch[1]) : 0;
            const tpmRequested = reqMatch ? Number(reqMatch[1]) : 0;
            const waitMs = parseGroqRetryWaitMs(lastErrText);
            if (tpmLimit > 0 && tpmRequested > tpmLimit || lowerErr.includes("request too large")) {
              messages2 = compactOpenAIMessagesForBudget(messages2, 6e3);
              maxTokens = Math.max(768, Math.min(1280, Math.floor(maxTokens / 2)));
              if (useTools && round === 0) {
                useTools = false;
              }
              continue;
            }
            if (waitMs > 0 && waitMs <= 2500 && retry === 0) {
              await sleepWithAbort(waitMs + 150, streamCtrl.signal);
              if (!streamCtrl.signal.aborted) continue;
            }
          }
        }
        throw new Error(
          `${params.provider.toUpperCase()} HTTP ${lastErrStatus}: ${cleanErrSnippet}`
        );
      }
      if (!res || !res.ok || !res.body) {
        throw new Error(
          `${params.provider.toUpperCase()} HTTP ${lastErrStatus}: ${lastErrText.slice(0, 320)}`
        );
      }
      const reader = res.body.getReader();
      const cancelReaderOnAbort = () => {
        void reader.cancel().catch(() => void 0);
      };
      streamCtrl.signal.addEventListener("abort", cancelReaderOnAbort, { once: true });
      const decoder = new TextDecoder();
      let buffer = "";
      let roundText = "";
      const toolCallAcc = /* @__PURE__ */ new Map();
      const processLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith(":") || !line.startsWith("data:")) return;
        const bodyStr = line.slice(5).trim();
        if (!bodyStr || bodyStr === "[DONE]") return;
        try {
          const parsed = JSON.parse(bodyStr);
          const errMsg = parsed.error?.message || parsed.message;
          if (errMsg) {
            throw new Error(`${params.provider.toUpperCase()} ERROR: ${errMsg}`);
          }
          const delta = parsed.choices?.[0]?.delta;
          const deltaText = extractOpenAITextDelta(delta?.content);
          if (deltaText) {
            roundText += deltaText;
            fullText += deltaText;
            params.onChunk(deltaText);
          }
          if (Array.isArray(delta?.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const prev = toolCallAcc.get(idx) || {
                id: tc.id || makeFallbackToolCallId(round, idx),
                name: "",
                argumentsText: ""
              };
              if (tc.id) prev.id = tc.id;
              if (tc.function?.name) prev.name += tc.function.name;
              if (tc.function?.arguments) prev.argumentsText += tc.function.arguments;
              toolCallAcc.set(idx, prev);
            }
          }
        } catch (err) {
          if (err instanceof SyntaxError) return;
          throw err;
        }
      };
      try {
        while (true) {
          if (streamCtrl.signal.aborted) break;
          const { done, value } = await reader.read();
          if (done) break;
          streamWatchdog.touch();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const l of lines) processLine(l);
        }
        if (buffer.trim() && !streamCtrl.signal.aborted) processLine(buffer);
      } finally {
        streamCtrl.signal.removeEventListener("abort", cancelReaderOnAbort);
        void reader.cancel().catch(() => void 0);
      }
      if (params.signal?.aborted || toolCallAcc.size === 0) break;
      const calls = Array.from(toolCallAcc.values());
      messages2.push({
        role: "assistant",
        content: roundText ? roundText : null,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: c.argumentsText || "{}" }
        }))
      });
      for (const c of calls) {
        let parsedArgs = {};
        const rawArgs = (c.argumentsText || "{}").trim();
        try {
          parsedArgs = JSON.parse(rawArgs);
        } catch {
          const cleaned = rawArgs.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
          try {
            parsedArgs = JSON.parse(cleaned || "{}");
          } catch {
            parsedArgs = {};
          }
        }
        const toolResult = await executeKashTool(c.name, parsedArgs, params.toolCtx);
        const serializedData = params.provider === "cohere" ? JSON.stringify(
          toolResult.data,
          (k, v) => k === "id" && typeof v === "number" ? String(v) : v
        ) : JSON.stringify(toolResult.data);
        messages2.push({
          role: "tool",
          tool_call_id: c.id,
          name: c.name,
          content: serializedData
        });
      }
    } finally {
      streamWatchdog.clear();
      params.signal?.removeEventListener("abort", onParentStreamAbort);
    }
  }
  return fullText;
}
async function runAnthropicWithTools(params) {
  const recent = params.history.slice(-18);
  const anthropicMessages = [];
  const pushAnthropicMsg = (role, content) => {
    const toBlocks = (c) => {
      if (Array.isArray(c)) return c;
      const txt = typeof c === "string" ? c.trim() : "";
      return txt ? [{ type: "text", text: txt }] : [{ type: "text", text: " " }];
    };
    const norm = typeof content === "string" ? content.trim() ? content : " " : content;
    if (anthropicMessages.length === 0 && role === "assistant") {
      return;
    }
    if (anthropicMessages.length > 0 && anthropicMessages[anthropicMessages.length - 1].role === role) {
      const prev = anthropicMessages[anthropicMessages.length - 1];
      if (typeof prev.content === "string" && typeof norm === "string") {
        prev.content = `${prev.content}

${norm}`;
      } else {
        prev.content = [...toBlocks(prev.content), ...toBlocks(norm)];
      }
      return;
    }
    anthropicMessages.push({ role, content: norm });
  };
  recent.forEach((msg, idx) => {
    const role = msg.role === "assistant" ? "assistant" : "user";
    const isRecent = idx >= recent.length - 2;
    if (role === "assistant" || !msg.attachments?.length) {
      pushAnthropicMsg(role, msg.content || " ");
      return;
    }
    if (!isRecent) {
      pushAnthropicMsg(
        "user",
        `[Anexos anteriores: ${msg.attachments.map((a) => a.name).join(", ")}]
${msg.content || ""}`.trim()
      );
      return;
    }
    const blocks = [];
    for (const att of msg.attachments) {
      if (att.dataBase64 && att.mimeType?.startsWith("image/")) {
        blocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: att.mimeType,
            data: att.dataBase64
          }
        });
      } else if (att.textPreview) {
        blocks.push({
          type: "text",
          text: `[Conte\xFAdo extra\xEDdo de ${att.name}]:
${att.textPreview.slice(0, 26e3)}`
        });
      }
    }
    if (msg.content) {
      blocks.push({ type: "text", text: msg.content });
    }
    pushAnthropicMsg("user", blocks.length ? blocks : msg.content || " ");
  });
  if (anthropicMessages.length === 0) {
    anthropicMessages.push({ role: "user", content: "Ol\xE1" });
  }
  const tools = params.disableTools ? [] : getAnthropicTools();
  let fullText = "";
  const MAX_ROUNDS = 6;
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (params.signal?.aborted) break;
    const reqCtrl = new AbortController();
    const onParentAbort = () => reqCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) reqCtrl.abort(params.signal.reason);
      else params.signal.addEventListener("abort", onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(reqCtrl, "ANTHROPIC", 25e3, 35e3);
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "x-api-key": params.apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json"
        },
        body: JSON.stringify({
          model: params.model,
          max_tokens: 4096,
          system: params.systemInstruction,
          messages: anthropicMessages,
          ...tools.length > 0 ? { tools } : {},
          stream: true
        }),
        signal: reqCtrl.signal
      });
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok || !res.body || contentType.includes("text/html")) {
        const errText = await res.text().catch(() => "");
        const snippet = errText.trim().startsWith("<") ? `Resposta HTML inesperada (HTTP ${res.status})` : errText.slice(0, 320);
        throw new Error(`ANTHROPIC HTTP ${res.status}: ${snippet}`);
      }
      const reader = res.body.getReader();
      const cancelReaderOnAbort = () => {
        void reader.cancel().catch(() => void 0);
      };
      reqCtrl.signal.addEventListener("abort", cancelReaderOnAbort, { once: true });
      const decoder = new TextDecoder();
      let buffer = "";
      const contentBlocks = [];
      const blockPartialJson = /* @__PURE__ */ new Map();
      const toolUses = [];
      const processLine = (rawLine) => {
        const line = rawLine.trim();
        if (!line.startsWith("data:")) return;
        const bodyStr = line.slice(5).trim();
        if (!bodyStr || bodyStr === "[DONE]") return;
        try {
          const ev = JSON.parse(bodyStr);
          if (ev.type === "error" && ev.error?.message) {
            throw new Error(`ANTHROPIC ERROR: ${ev.error.message}`);
          }
          if (ev.type === "content_block_start" && ev.content_block && typeof ev.index === "number") {
            contentBlocks[ev.index] = { ...ev.content_block };
            if (ev.content_block.type === "tool_use") {
              blockPartialJson.set(ev.index, "");
            }
          } else if (ev.type === "content_block_delta" && ev.delta && typeof ev.index === "number") {
            if (ev.delta.type === "text_delta" && ev.delta.text) {
              fullText += ev.delta.text;
              params.onChunk(ev.delta.text);
              const cur = contentBlocks[ev.index] || { type: "text", text: "" };
              cur.text = `${String(cur.text || "")}${ev.delta.text}`;
              contentBlocks[ev.index] = cur;
            } else if (ev.delta.type === "input_json_delta" && ev.delta.partial_json) {
              blockPartialJson.set(
                ev.index,
                (blockPartialJson.get(ev.index) || "") + ev.delta.partial_json
              );
            }
          }
        } catch (err) {
          if (err instanceof SyntaxError) return;
          throw err;
        }
      };
      try {
        while (true) {
          if (reqCtrl.signal.aborted) break;
          const { done, value } = await reader.read();
          if (done) break;
          watchdog.touch();
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const l of lines) processLine(l);
        }
        if (buffer.trim() && !reqCtrl.signal.aborted) processLine(buffer);
      } finally {
        reqCtrl.signal.removeEventListener("abort", cancelReaderOnAbort);
        void reader.cancel().catch(() => void 0);
      }
      contentBlocks.forEach((b, idx) => {
        if (b?.type === "tool_use") {
          const rawJson = blockPartialJson.get(idx) || "{}";
          let parsedInput = {};
          try {
            parsedInput = JSON.parse(rawJson);
          } catch {
            parsedInput = {};
          }
          b.input = parsedInput;
          toolUses.push({
            id: String(b.id || `tool_${round}_${idx}`),
            name: String(b.name || ""),
            input: parsedInput
          });
        }
      });
      if (params.signal?.aborted || toolUses.length === 0) break;
      anthropicMessages.push({
        role: "assistant",
        content: contentBlocks.filter(Boolean)
      });
      const resultBlocks = [];
      for (const tu of toolUses) {
        const resTool = await executeKashTool(tu.name, tu.input, params.toolCtx);
        resultBlocks.push({
          type: "tool_result",
          tool_use_id: tu.id,
          content: JSON.stringify(resTool.data)
        });
      }
      anthropicMessages.push({ role: "user", content: resultBlocks });
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener("abort", onParentAbort);
    }
  }
  return fullText;
}
async function executeProviderAttempt(params) {
  const { provider } = params;
  if (provider === "openai") {
    const key2 = getProviderRawKey("openai");
    if (!key2) {
      throw new Error("O modelo OpenAI selecionado n\xE3o est\xE1 habilitado no servidor no momento.");
    }
    const text3 = await runOpenAICompatibleWithTools({
      provider: "openai",
      url: "https://api.openai.com/v1/chat/completions",
      apiKey: key2,
      model: params.apiModel,
      allowImages: true,
      disableTools: params.disableTools,
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal
    });
    return { fullText: text3, providerUsed: `openai/${params.apiModel}` };
  }
  if (provider === "anthropic") {
    const key2 = getProviderRawKey("anthropic");
    if (!key2) {
      throw new Error("O modelo Claude selecionado n\xE3o est\xE1 habilitado no servidor no momento.");
    }
    const anthropicModel = await resolveAnthropicModelName(key2, params.apiModel);
    const text3 = await runAnthropicWithTools({
      apiKey: key2,
      model: anthropicModel,
      disableTools: params.disableTools,
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal
    });
    return { fullText: text3, providerUsed: `anthropic/${anthropicModel}` };
  }
  if (provider === "groq") {
    const key2 = getProviderRawKey("groq");
    if (!key2) {
      throw new Error("O provedor Groq n\xE3o est\xE1 habilitado no servidor no momento.");
    }
    const explicitModel = params.apiModel && params.apiModel !== "auto" ? params.apiModel : "";
    const triedModels = /* @__PURE__ */ new Set();
    let groqModel = explicitModel || await resolveGroqModelName(key2);
    let lastGroqErr = null;
    for (let groqHop = 0; groqHop < 2; groqHop++) {
      triedModels.add(groqModel);
      let emittedForHop = false;
      try {
        const text3 = await runOpenAICompatibleWithTools({
          provider: "groq",
          url: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: key2,
          model: groqModel,
          allowImages: groqModel.toLowerCase().includes("llama-4"),
          disableTools: params.disableTools,
          systemInstruction: params.systemInstruction,
          history: params.history,
          toolCtx: params.toolCtx,
          onChunk: (piece) => {
            if (piece) emittedForHop = true;
            params.onChunk(piece);
          },
          signal: params.signal
        });
        recordProviderSuccess("groq", groqModel);
        return { fullText: text3, providerUsed: `groq/${groqModel}` };
      } catch (groqErr) {
        lastGroqErr = groqErr;
        if (params.signal?.aborted || emittedForHop) {
          throw groqErr;
        }
        recordProviderFailure("groq", groqErr, groqModel);
        const msg = groqErr instanceof Error ? groqErr.message : String(groqErr);
        const canTrySiblingGroq = /GROQ HTTP (400|404|429)/i.test(msg) && groqHop === 0;
        if (canTrySiblingGroq) {
          const nextModel = await resolveGroqModelName(key2, triedModels);
          if (nextModel && !triedModels.has(nextModel) && getEffectiveCandidateHealth("groq", nextModel).status === "healthy") {
            groqModel = nextModel;
            continue;
          }
        }
        throw Object.assign(
          groqErr instanceof Error ? groqErr : new Error(msg),
          { failedModel: groqModel }
        );
      }
    }
    throw lastGroqErr || new Error("Groq indispon\xEDvel no momento.");
  }
  if (provider === "openrouter") {
    const key2 = getProviderRawKey("openrouter");
    if (!key2) {
      throw new Error("O provedor OpenRouter n\xE3o est\xE1 habilitado no servidor no momento.");
    }
    const appOrigin = process.env.APP_URL?.trim() || "https://kash-ia.local";
    const text3 = await runOpenAICompatibleWithTools({
      provider: "openrouter",
      url: "https://openrouter.ai/api/v1/chat/completions",
      apiKey: key2,
      model: params.apiModel || "openrouter/free",
      allowImages: true,
      disableTools: params.disableTools,
      extraHeaders: { "HTTP-Referer": appOrigin, "X-Title": "Kash IA" },
      systemInstruction: params.systemInstruction,
      history: params.history,
      toolCtx: params.toolCtx,
      onChunk: params.onChunk,
      signal: params.signal
    });
    return { fullText: text3, providerUsed: `openrouter/${params.apiModel || "openrouter/free"}` };
  }
  if (provider === "cohere") {
    const key2 = getProviderRawKey("cohere");
    if (!key2) {
      throw new Error("O modelo Cohere selecionado n\xE3o est\xE1 habilitado no servidor no momento.");
    }
    const explicitModel = params.apiModel && params.apiModel !== "auto" ? params.apiModel : "";
    const cohereModel = explicitModel || await resolveCohereModelName(key2);
    try {
      const text3 = await runOpenAICompatibleWithTools({
        provider: "cohere",
        url: "https://api.cohere.com/compatibility/v1/chat/completions",
        apiKey: key2,
        model: cohereModel,
        allowImages: cohereModel.toLowerCase().includes("vision"),
        disableTools: params.disableTools,
        systemInstruction: params.systemInstruction,
        history: params.history,
        toolCtx: params.toolCtx,
        onChunk: params.onChunk,
        signal: params.signal
      });
      return { fullText: text3, providerUsed: `cohere/${cohereModel}` };
    } catch (cohereErr) {
      const msg = cohereErr instanceof Error ? cohereErr.message : String(cohereErr);
      if (explicitModel && /COHERE HTTP (400|404)/i.test(msg)) {
        const autoModel = await resolveCohereModelName(key2);
        if (autoModel !== explicitModel) {
          const text3 = await runOpenAICompatibleWithTools({
            provider: "cohere",
            url: "https://api.cohere.com/compatibility/v1/chat/completions",
            apiKey: key2,
            model: autoModel,
            allowImages: autoModel.toLowerCase().includes("vision"),
            disableTools: params.disableTools,
            systemInstruction: params.systemInstruction,
            history: params.history,
            toolCtx: params.toolCtx,
            onChunk: params.onChunk,
            signal: params.signal
          });
          return { fullText: text3, providerUsed: `cohere/${autoModel}` };
        }
      }
      throw cohereErr;
    }
  }
  const key = getProviderRawKey("gemini");
  if (!key) {
    throw new Error("O provedor Gemini n\xE3o est\xE1 habilitado no servidor no momento.");
  }
  const text2 = await runGeminiWithTools({
    apiModel: params.apiModel,
    thinkingLevel: params.thinkingLevel,
    systemInstruction: params.systemInstruction,
    history: params.history,
    enableGoogleSearch: params.enableGoogleSearch,
    disableTools: params.disableTools,
    toolCtx: params.toolCtx,
    onChunk: params.onChunk,
    signal: params.signal
  });
  return { fullText: text2, providerUsed: `gemini/${params.apiModel}` };
}
function buildFailoverPlan(modelCfg, effectiveThinkingLevel) {
  const candidates = [];
  const seenKeys = /* @__PURE__ */ new Set();
  const pushUnique = (c) => {
    const key = `${c.provider}:${c.apiModel}`;
    if (!seenKeys.has(key) && isProviderConfigured(c.provider)) {
      seenKeys.add(key);
      candidates.push(c);
    }
  };
  pushUnique({
    provider: modelCfg.provider,
    apiModel: modelCfg.apiModel,
    thinkingLevel: effectiveThinkingLevel,
    isPrimary: true
  });
  if (modelCfg.provider === "gemini") {
    if (modelCfg.apiModel === "gemini-4-hydrogen") {
      pushUnique({
        provider: "gemini",
        apiModel: "gemini-3.1-flash-lite",
        thinkingLevel: ThinkingLevel2.MINIMAL
      });
    } else {
      pushUnique({
        provider: "gemini",
        apiModel: "gemini-4-hydrogen",
        thinkingLevel: ThinkingLevel2.LOW
      });
    }
  }
  const providerPool = [
    "gemini",
    "anthropic",
    "groq",
    "cohere",
    "openrouter",
    "openai"
  ];
  const configuredPool = providerPool.filter((p) => isProviderConfigured(p));
  const rotatedPool = [];
  if (configuredPool.length > 0) {
    const startIdx = fallbackRotationCursor % configuredPool.length;
    for (let offset = 0; offset < configuredPool.length; offset++) {
      rotatedPool.push(configuredPool[(startIdx + offset) % configuredPool.length]);
    }
  }
  const defaultsForProvider = (p) => {
    switch (p) {
      case "gemini":
        return [
          { provider: "gemini", apiModel: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel2.LOW },
          { provider: "gemini", apiModel: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel2.MINIMAL }
        ];
      case "anthropic":
        return [
          {
            provider: "anthropic",
            apiModel: modelCfg.tier === "raciocinio" ? "claude-sonnet-5-5" : "claude-haiku-5-5"
          }
        ];
      case "groq":
        return [{ provider: "groq", apiModel: "auto" }];
      case "cohere":
        return [{ provider: "cohere", apiModel: "auto" }];
      case "openrouter":
        return [{ provider: "openrouter", apiModel: "openrouter/free" }];
      case "openai":
        return [{ provider: "openai", apiModel: "gpt-4o-mini" }];
    }
  };
  for (const p of rotatedPool) {
    for (const c of defaultsForProvider(p)) {
      pushUnique(c);
    }
  }
  const score = (c, idx) => {
    const health = getEffectiveCandidateHealth(c.provider, c.apiModel);
    if (health.status === "healthy") {
      return (c.isPrimary ? 0 : 100) + idx;
    }
    if (health.status === "rate_limited" || health.status === "error") {
      return 1e3 + idx;
    }
    return 2e3 + idx;
  };
  return candidates.map((c, idx) => ({ c, s: score(c, idx) })).sort((a, b) => a.s - b.s).map((item) => item.c);
}
async function runUniversalChatWithTools(params) {
  const { modelCfg } = params;
  const plan = buildFailoverPlan(modelCfg, params.effectiveThinkingLevel);
  if (plan.length === 0) {
    throw new Error("Nenhum provedor de IA est\xE1 dispon\xEDvel no servidor neste momento.");
  }
  let lastError = null;
  let firstQuotaError = null;
  let failedOver = false;
  for (let i = 0; i < plan.length; i++) {
    if (params.signal?.aborted) {
      return {
        fullText: "",
        sources: Array.from(params.toolCtx.collectedSources.values()),
        images: params.toolCtx.collectedImages,
        savedFiles: params.toolCtx.collectedSavedFiles,
        providerUsed: `${modelCfg.provider}/${modelCfg.apiModel}`,
        aborted: true
      };
    }
    const attempt = plan[i];
    let emittedInAttempt = false;
    let attemptText = "";
    if (i > 0 && !failedOver) {
      failedOver = true;
      fallbackRotationCursor = (fallbackRotationCursor + 1) % 6;
    }
    try {
      const out = await executeProviderAttempt({
        provider: attempt.provider,
        apiModel: attempt.apiModel,
        thinkingLevel: attempt.thinkingLevel,
        systemInstruction: params.systemInstruction,
        history: params.history,
        enableGoogleSearch: params.enableGoogleSearch,
        disableTools: params.disableTools,
        toolCtx: params.toolCtx,
        onChunk: (piece) => {
          if (piece) {
            emittedInAttempt = true;
            attemptText += piece;
            params.onChunk(piece);
          }
        },
        signal: params.signal
      });
      if (params.signal?.aborted) {
        return {
          fullText: out.fullText || attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: out.providerUsed,
          aborted: true
        };
      }
      const hasOutput = Boolean((out.fullText || attemptText).trim()) || params.toolCtx.collectedImages.length > 0 || params.toolCtx.collectedSavedFiles.length > 0;
      if (hasOutput) {
        const resolvedActualModel = out.providerUsed.includes("/") ? out.providerUsed.slice(out.providerUsed.indexOf("/") + 1) : attempt.apiModel;
        recordProviderSuccess(attempt.provider, resolvedActualModel);
        return {
          fullText: out.fullText || attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: out.providerUsed,
          aborted: false
        };
      }
      const emptyErr = new Error(
        `${attempt.provider.toUpperCase()} retornou resposta vazia (${attempt.apiModel}).`
      );
      lastError = emptyErr;
      recordProviderFailure(attempt.provider, emptyErr, attempt.apiModel);
    } catch (err) {
      if (params.signal?.aborted || err instanceof Error && err.name === "AbortError") {
        return {
          fullText: attemptText,
          sources: Array.from(params.toolCtx.collectedSources.values()),
          images: params.toolCtx.collectedImages,
          savedFiles: params.toolCtx.collectedSavedFiles,
          providerUsed: `${attempt.provider}/${attempt.apiModel}`,
          aborted: true
        };
      }
      const errWithMeta = err;
      const failedModelLabel = errWithMeta?.failedModel || attempt.apiModel;
      if (attempt.provider !== "groq") {
        recordProviderFailure(attempt.provider, err, failedModelLabel);
      }
      if (!firstQuotaError && isQuotaGeminiError(err)) {
        firstQuotaError = err;
      }
      lastError = err;
      if (emittedInAttempt) {
        throw err;
      }
      console.info(
        `[AI Failover] ${attempt.provider}/${failedModelLabel} indispon\xEDvel (${err instanceof Error ? err.message.slice(0, 140) : String(err)}); alternando para pr\xF3ximo modelo dispon\xEDvel...`
      );
    }
  }
  const effectiveErr = firstQuotaError && isTransientGeminiError(lastError) ? firstQuotaError : lastError;
  if (effectiveErr) {
    throw effectiveErr;
  }
  return {
    fullText: "",
    sources: Array.from(params.toolCtx.collectedSources.values()),
    images: params.toolCtx.collectedImages,
    savedFiles: params.toolCtx.collectedSavedFiles,
    providerUsed: `${modelCfg.provider}/${modelCfg.apiModel}`
  };
}
function apiKeySafe(key) {
  return key.trim();
}
async function runGeminiStudioStructuredApp(params) {
  const pickThinkingForGemini = (modelName, requested) => {
    if (modelName === "gemini-3.1-flash-lite") return ThinkingLevel2.MINIMAL;
    if (requested === ThinkingLevel2.HIGH || requested === ThinkingLevel2.XHIGH) {
      return ThinkingLevel2.MEDIUM;
    }
    if (requested === ThinkingLevel2.MEDIUM) return ThinkingLevel2.MEDIUM;
    return ThinkingLevel2.LOW;
  };
  const primaryModel = params.apiModel.startsWith("gemini-") ? params.apiModel : "gemini-4-hydrogen";
  const attempts = [
    {
      apiModel: primaryModel,
      thinkingLevel: pickThinkingForGemini(primaryModel, params.thinkingLevel)
    },
    ...primaryModel !== "gemini-4-hydrogen" ? [{ apiModel: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel2.MEDIUM }] : [],
    ...primaryModel !== "gemini-3.1-flash-lite" ? [{ apiModel: "gemini-3.1-flash-lite", thinkingLevel: ThinkingLevel2.MINIMAL }] : []
  ];
  let lastError = null;
  for (const attempt of attempts) {
    if (params.signal?.aborted) break;
    let accumulated = "";
    const attemptCtrl = new AbortController();
    const onParentAbort = () => attemptCtrl.abort(params.signal?.reason);
    if (params.signal) {
      if (params.signal.aborted) attemptCtrl.abort(params.signal.reason);
      else params.signal.addEventListener("abort", onParentAbort, { once: true });
    }
    const watchdog = createStreamWatchdog(
      attemptCtrl,
      `GEMINI STUDIO (${attempt.apiModel})`,
      3e4,
      45e3
    );
    try {
      const stream = await withRetry(
        () => ai.models.generateContentStream({
          model: attempt.apiModel,
          contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
          config: {
            abortSignal: attemptCtrl.signal,
            systemInstruction: params.systemInstruction,
            thinkingConfig: { thinkingLevel: attempt.thinkingLevel },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type3.OBJECT,
              properties: {
                projectName: {
                  type: Type3.STRING,
                  description: "Nome curto do aplicativo em portugu\xEAs ou ingl\xEAs."
                },
                summary: {
                  type: Type3.STRING,
                  description: "Resumo objetivo em portugu\xEAs do que foi criado ou atualizado."
                },
                entryFile: {
                  type: Type3.STRING,
                  description: "Arquivo principal de entrada, ex: index.html ou index.ts."
                },
                files: {
                  type: Type3.ARRAY,
                  items: {
                    type: Type3.OBJECT,
                    properties: {
                      path: {
                        type: Type3.STRING,
                        description: "Nome do arquivo, ex: index.html, styles.css, app.js, App.jsx."
                      },
                      content: {
                        type: Type3.STRING,
                        description: "Conte\xFAdo completo, limpo e funcional do arquivo."
                      }
                    },
                    required: ["path", "content"]
                  }
                }
              },
              required: ["projectName", "summary", "entryFile", "files"]
            }
          }
        }),
        2,
        attemptCtrl.signal
      );
      for await (const chunk of stream) {
        watchdog.touch();
        if (params.signal?.aborted || attemptCtrl.signal.aborted) break;
        if (chunk.text) {
          accumulated += chunk.text;
          params.onProgress?.(accumulated.length, accumulated);
        }
      }
      if (accumulated.trim()) {
        recordProviderSuccess("gemini", attempt.apiModel);
        return {
          fullText: accumulated,
          modelUsed: `gemini/${attempt.apiModel}`
        };
      }
    } catch (err) {
      if (params.signal?.aborted) throw err;
      recordProviderFailure("gemini", err, attempt.apiModel);
      lastError = err;
      if (accumulated.trim().length > 300) {
        return {
          fullText: accumulated,
          modelUsed: `gemini/${attempt.apiModel}`
        };
      }
    } finally {
      watchdog.clear();
      params.signal?.removeEventListener("abort", onParentAbort);
    }
  }
  throw lastError || new Error("N\xE3o foi poss\xEDvel gerar o aplicativo via Gemini.");
}

// src/lib/conversationContext.ts
import { ThinkingLevel as ThinkingLevel3 } from "@google/genai";
import { and as and5, asc, eq as eq6, gt, lt } from "drizzle-orm";
init_schema();
var RECENT_HISTORY_WINDOW = 18;
var SUMMARY_BATCH_MIN_MESSAGES = 6;
var MAX_SUMMARY_CHARS = 1800;
function compactMessageSnippet(content, maxLen) {
  const clean = (content || "").replace(/<<<FILE:([^:>]+):?[^>]*>>>[\s\S]*?<<<END_FILE>>>/g, "[Arquivo inline: $1]").replace(/<<<SAVED_FILE:\d+:([^:]+):[^>]+>>>/g, "[Arquivo salvo: $1]").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(80, maxLen - 3))}...`;
}
function buildExtractiveFallbackSummary(previousSummary, olderMessages) {
  const lines = [];
  if (previousSummary.trim()) {
    lines.push(previousSummary.trim().slice(0, 800));
  }
  const sampled = olderMessages.length <= 12 ? olderMessages : [
    ...olderMessages.slice(0, 4),
    ...olderMessages.slice(Math.floor(olderMessages.length / 2) - 2, Math.floor(olderMessages.length / 2) + 2),
    ...olderMessages.slice(-4)
  ];
  for (const m of sampled) {
    const label = m.role === "assistant" ? "IA" : "Usu\xE1rio";
    const snippet = compactMessageSnippet(m.content, 160);
    if (snippet) {
      lines.push(`- ${label}: ${snippet}`);
    }
  }
  return lines.join("\n").slice(0, MAX_SUMMARY_CHARS);
}
async function ensureConversationContextSummary(params) {
  const {
    conversationId,
    userId,
    currentSummary,
    summarizedUpToMessageId,
    oldestRecentMessageId,
    signal
  } = params;
  if (!oldestRecentMessageId || signal?.aborted) {
    return currentSummary;
  }
  const olderBatch = await db.select({
    id: messages.id,
    role: messages.role,
    content: messages.content,
    createdAt: messages.createdAt
  }).from(messages).where(
    and5(
      eq6(messages.conversationId, conversationId),
      eq6(messages.userId, userId),
      gt(messages.id, summarizedUpToMessageId),
      lt(messages.id, oldestRecentMessageId)
    )
  ).orderBy(asc(messages.id)).limit(42);
  if (olderBatch.length < SUMMARY_BATCH_MIN_MESSAGES) {
    return currentSummary;
  }
  const maxSummarizedId = olderBatch[olderBatch.length - 1].id;
  const formattedTranscript = olderBatch.map((m) => {
    const who = m.role === "assistant" ? "Assistente" : "Usu\xE1rio";
    return `${who}: ${compactMessageSnippet(m.content, 360)}`;
  }).join("\n");
  let nextSummary = "";
  if (process.env.GEMINI_API_KEY?.trim() && !signal?.aborted) {
    const summaryCtrl = new AbortController();
    const timer = setTimeout(() => summaryCtrl.abort(), 2400);
    const onParentAbort = () => summaryCtrl.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });
    try {
      const prompt = [
        "Atualize o resumo t\xE9cnico-factual desta conversa em portugu\xEAs brasileiro para preservar mem\xF3ria de longo prazo.",
        "Regras obrigat\xF3rias:",
        "- Preserve instru\xE7\xF5es expl\xEDcitas do usu\xE1rio, restri\xE7\xF5es, prefer\xEAncias de formato/linguagem, nomes pr\xF3prios, metas, decis\xF5es j\xE1 tomadas e nomes de arquivos/projetos.",
        "- Seja denso e objetivo (m\xE1ximo 10 t\xF3picos curtos em lista). N\xE3o invente nada.",
        currentSummary.trim() ? `
Resumo anterior acumulado:
${currentSummary.trim()}` : "",
        `
Novas mensagens antigas a incorporar:
${formattedTranscript}`
      ].filter(Boolean).join("\n");
      const resp = await ai.models.generateContent({
        model: "gemini-3.1-flash-lite",
        contents: prompt,
        config: {
          abortSignal: summaryCtrl.signal,
          thinkingConfig: { thinkingLevel: ThinkingLevel3.MINIMAL },
          maxOutputTokens: 420
        }
      });
      nextSummary = (resp.text || "").trim().slice(0, MAX_SUMMARY_CHARS);
    } catch {
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onParentAbort);
    }
  }
  if (!nextSummary) {
    nextSummary = buildExtractiveFallbackSummary(currentSummary, olderBatch);
  }
  if (nextSummary && maxSummarizedId > summarizedUpToMessageId) {
    void db.update(conversations).set({
      contextSummary: nextSummary,
      summarizedUpToMessageId: maxSummarizedId
    }).where(
      and5(
        eq6(conversations.id, conversationId),
        eq6(conversations.userId, userId)
      )
    ).catch(() => void 0);
  }
  return nextSummary || currentSummary;
}
function compactHistoryForContext(history, maxTotalChars = 48e3) {
  if (history.length <= 2) return history;
  let totalChars = history.reduce((acc, m) => acc + (m.content?.length || 0), 0);
  if (totalChars <= maxTotalChars) return history;
  const compacted = history.map((msg, idx) => {
    const isVeryRecent = idx >= history.length - 4;
    if (isVeryRecent || (msg.content?.length || 0) <= 2200) {
      return msg;
    }
    const trimmed = compactMessageSnippet(msg.content, 1400);
    totalChars -= Math.max(0, (msg.content?.length || 0) - trimmed.length);
    return {
      ...msg,
      content: trimmed
    };
  });
  if (totalChars <= maxTotalChars) return compacted;
  const trimmedOlder = compacted.map((msg, idx) => {
    if (idx >= compacted.length - 2 || (msg.content?.length || 0) <= 650) {
      return msg;
    }
    return {
      ...msg,
      content: compactMessageSnippet(msg.content, 600)
    };
  });
  totalChars = trimmedOlder.reduce((acc, m) => acc + (m.content?.length || 0), 0);
  if (totalChars <= maxTotalChars) return trimmedOlder;
  const bounded = [...trimmedOlder];
  while (bounded.length > 2 && totalChars > maxTotalChars) {
    const removed = bounded.shift();
    if (removed) {
      totalChars -= removed.content?.length || 0;
    }
  }
  return bounded;
}

// src/lib/stripeBilling.ts
import Stripe from "stripe";
import { desc as desc4, eq as eq7 } from "drizzle-orm";
init_schema();
function getStripeSecretKey() {
  return (process.env.STRIPE_SECRET_KEY || "").trim();
}
function getStripeWebhookSecret() {
  return (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
}
function getStripeClient() {
  const key = getStripeSecretKey();
  if (!key) return null;
  return new Stripe(key);
}
function getStripeConfigStatus() {
  const secretKey = getStripeSecretKey();
  const webhookSecret = getStripeWebhookSecret();
  return {
    stripeSecretConfigured: Boolean(secretKey),
    stripeMode: secretKey.startsWith("sk_live_") ? "live" : secretKey.startsWith("sk_test_") || secretKey.startsWith("rk_test_") ? "test" : "unconfigured",
    webhookSecretConfigured: Boolean(webhookSecret)
  };
}
var stripePriceCache = /* @__PURE__ */ new Map();
async function fetchStripePriceInfo(stripe, priceId) {
  if (!priceId) return null;
  const cached = stripePriceCache.get(priceId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }
  try {
    const price = await stripe.prices.retrieve(priceId);
    const interval = price.recurring?.interval === "year" ? "annual" : price.recurring?.interval === "month" ? "monthly" : "unknown";
    const info = {
      unitAmount: typeof price.unit_amount === "number" ? price.unit_amount : 0,
      currency: (price.currency || "brl").toLowerCase(),
      interval,
      expiresAt: Date.now() + 5 * 60 * 1e3
    };
    stripePriceCache.set(priceId, info);
    return info;
  } catch (err) {
    console.warn(`N\xE3o foi poss\xEDvel consultar o Price ID ${priceId} na Stripe:`, err);
    return null;
  }
}
async function getPlansWithLiveStripePricing() {
  const rawPlans = await getAllPlanConfigs({ includeRawPriceIds: true });
  const stripe = getStripeClient();
  const enriched = await Promise.all(
    rawPlans.map(async (plan) => {
      const base = plan.id === "free" || !stripe ? plan : await (async () => {
        const [mInfo, aInfo] = await Promise.all([
          plan.stripePriceIdMonthly ? fetchStripePriceInfo(stripe, plan.stripePriceIdMonthly) : null,
          plan.stripePriceIdAnnual ? fetchStripePriceInfo(stripe, plan.stripePriceIdAnnual) : null
        ]);
        return {
          ...plan,
          monthlyPriceCents: mInfo && mInfo.unitAmount > 0 ? mInfo.unitAmount : plan.monthlyPriceCents,
          annualPriceCents: aInfo && aInfo.unitAmount > 0 ? aInfo.unitAmount : plan.annualPriceCents,
          currency: mInfo?.currency || aInfo?.currency || plan.currency
        };
      })();
      return {
        ...base,
        stripePriceIdMonthly: "",
        stripePriceIdAnnual: ""
      };
    })
  );
  return enriched;
}
async function getOrCreateStripeCustomer(dbUser, stripeOverride) {
  const stripe = stripeOverride || getStripeClient();
  if (!stripe) {
    throw new Error(
      "STRIPE_SECRET_KEY n\xE3o configurada no servidor. Configure a chave de API da Stripe para processar assinaturas."
    );
  }
  const sub = await getOrCreateUserSubscriptionRow(dbUser.id);
  if (sub.stripeCustomerId) {
    return sub.stripeCustomerId;
  }
  const customer = await stripe.customers.create({
    email: dbUser.email,
    name: dbUser.displayName || dbUser.email.split("@")[0],
    metadata: {
      userId: String(dbUser.id),
      uid: dbUser.uid
    }
  });
  await db.update(subscriptions).set({
    stripeCustomerId: customer.id,
    updatedAt: /* @__PURE__ */ new Date()
  }).where(eq7(subscriptions.userId, dbUser.id));
  return customer.id;
}
async function createStripeCheckoutSession(params) {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error(
      "Integra\xE7\xE3o Stripe ainda n\xE3o ativada: defina STRIPE_SECRET_KEY nas vari\xE1veis de ambiente do servidor."
    );
  }
  const priceId = await resolveServerPriceId(params.plan, params.billingInterval);
  if (!priceId) {
    const intervalLabel = params.billingInterval === "annual" ? "Anual" : "Mensal";
    throw new Error(
      `Plano ${params.plan.toUpperCase()} (${intervalLabel}) ainda n\xE3o dispon\xEDvel para assinatura no servidor.`
    );
  }
  const customerId = await getOrCreateStripeCustomer(params.dbUser, stripe);
  const safeOrigin = params.origin.replace(/\/+$/, "");
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: String(params.dbUser.id),
    line_items: [
      {
        price: priceId,
        quantity: 1
      }
    ],
    allow_promotion_codes: true,
    metadata: {
      userId: String(params.dbUser.id),
      plan: params.plan,
      billingInterval: params.billingInterval
    },
    subscription_data: {
      metadata: {
        userId: String(params.dbUser.id),
        plan: params.plan,
        billingInterval: params.billingInterval
      }
    },
    success_url: `${safeOrigin}/?view=premium&checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${safeOrigin}/?view=premium&checkout=canceled`
  });
  if (!session.url) {
    throw new Error("Stripe n\xE3o retornou uma URL v\xE1lida para o Checkout.");
  }
  return {
    url: session.url,
    sessionId: session.id
  };
}
async function createStripePortalSession(params) {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error("STRIPE_SECRET_KEY n\xE3o configurada no servidor.");
  }
  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  if (!sub.stripeCustomerId) {
    throw new Error("Nenhuma conta de cobran\xE7a Stripe vinculada a este usu\xE1rio ainda.");
  }
  const portal = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: params.returnUrl
  });
  return { url: portal.url };
}
function readSubscriptionPeriods(sub) {
  const firstItem = sub.items?.data?.[0];
  const rawSub = sub;
  const startUnix = firstItem?.current_period_start ?? rawSub.current_period_start ?? null;
  const endUnix = firstItem?.current_period_end ?? rawSub.current_period_end ?? null;
  return {
    periodStart: typeof startUnix === "number" ? new Date(startUnix * 1e3) : null,
    periodEnd: typeof endUnix === "number" ? new Date(endUnix * 1e3) : null
  };
}
async function resolveUserIdForStripeCustomerOrMetadata(params) {
  if (params.metadataUserId) {
    const parsed = Number(params.metadataUserId);
    if (Number.isInteger(parsed) && parsed > 0) {
      const [u] = await db.select({ id: users.id }).from(users).where(eq7(users.id, parsed)).limit(1);
      if (u) return u.id;
    }
  }
  if (params.customerId) {
    const [sub] = await db.select({ userId: subscriptions.userId }).from(subscriptions).where(eq7(subscriptions.stripeCustomerId, params.customerId)).limit(1);
    if (sub) return sub.userId;
  }
  return null;
}
async function syncSubscriptionFromStripeObject(stripeSub, fallbackUserId) {
  const customerId = typeof stripeSub.customer === "string" ? stripeSub.customer : stripeSub.customer?.id || "";
  const userId = fallbackUserId || await resolveUserIdForStripeCustomerOrMetadata({
    customerId,
    metadataUserId: stripeSub.metadata?.userId
  });
  if (!userId) {
    console.warn(
      `Webhook Stripe: usu\xE1rio n\xE3o encontrado para assinatura ${stripeSub.id} (customer ${customerId}).`
    );
    return;
  }
  const firstItem = stripeSub.items?.data?.[0];
  const priceObj = firstItem?.price;
  const priceId = typeof priceObj === "string" ? priceObj : priceObj?.id || "";
  const mappedFromPrice = priceId ? await resolvePlanFromPriceId(priceId) : null;
  const metaPlan = stripeSub.metadata?.plan ? normalizePlanId(stripeSub.metadata.plan) : null;
  const recurringInterval = priceObj && typeof priceObj !== "string" ? priceObj.recurring?.interval === "year" ? "annual" : priceObj.recurring?.interval === "month" ? "monthly" : "none" : "none";
  let plan = mappedFromPrice?.plan || metaPlan || "free";
  let billingInterval = mappedFromPrice?.billingInterval || (stripeSub.metadata?.billingInterval === "annual" || stripeSub.metadata?.billingInterval === "monthly" ? stripeSub.metadata.billingInterval : recurringInterval);
  if (stripeSub.status === "canceled" || stripeSub.status === "incomplete_expired") {
    plan = "free";
    billingInterval = "none";
  }
  const { periodStart, periodEnd } = readSubscriptionPeriods(stripeSub);
  const [existing] = await db.select().from(subscriptions).where(eq7(subscriptions.userId, userId)).limit(1);
  await db.insert(subscriptions).values({
    userId,
    stripeCustomerId: customerId,
    stripeSubscriptionId: stripeSub.status === "canceled" ? null : stripeSub.id,
    stripePriceId: stripeSub.status === "canceled" ? "" : priceId,
    plan,
    billingInterval,
    status: stripeSub.status,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
    updatedAt: /* @__PURE__ */ new Date()
  }).onConflictDoUpdate({
    target: subscriptions.userId,
    set: {
      stripeCustomerId: customerId || existing?.stripeCustomerId || "",
      stripeSubscriptionId: stripeSub.status === "canceled" ? null : stripeSub.id,
      stripePriceId: stripeSub.status === "canceled" ? "" : priceId,
      plan,
      billingInterval,
      status: stripeSub.status,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
      updatedAt: /* @__PURE__ */ new Date()
    }
  });
  if (existing && (existing.plan !== plan || existing.status !== stripeSub.status || existing.cancelAtPeriodEnd !== Boolean(stripeSub.cancel_at_period_end))) {
    let title = `Assinatura atualizada: ${plan.toUpperCase()}`;
    let body = `Status atual da assinatura: ${stripeSub.status}.`;
    if (stripeSub.status === "active" && stripeSub.cancel_at_period_end) {
      title = `Cancelamento agendado (${plan.toUpperCase()})`;
      body = periodEnd ? `Seu acesso ${plan.toUpperCase()} permanece ativo at\xE9 ${periodEnd.toLocaleDateString("pt-BR")}.` : "Sua assinatura n\xE3o ser\xE1 renovada ao fim do ciclo atual.";
    } else if (stripeSub.status === "active" && (plan === "pro" || plan === "ultra")) {
      title = `KASH ${plan.toUpperCase()} ativado`;
      body = `Seu plano ${plan.toUpperCase()} est\xE1 ativo e todos os benef\xEDcios foram liberados.`;
    } else if (stripeSub.status === "past_due" || stripeSub.status === "unpaid") {
      title = "Pagamento pendente na assinatura";
      body = "N\xE3o foi poss\xEDvel confirmar a cobran\xE7a. Atualize seu m\xE9todo de pagamento para manter o acesso Premium.";
    } else if (stripeSub.status === "canceled") {
      title = "Assinatura encerrada";
      body = "Sua conta retornou ao plano FREE.";
    }
    await db.insert(notifications).values({
      userId,
      title,
      body,
      kind: "billing",
      linkView: "premium"
    }).catch(() => void 0);
  }
}
async function changeStripeSubscriptionPlan(params) {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error("STRIPE_SECRET_KEY n\xE3o configurada no servidor.");
  }
  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  const { isEntitlementActive } = computeEffectivePlanFromSubscription(sub);
  if (!sub.stripeSubscriptionId || !isEntitlementActive || sub.plan === "free") {
    return { requiresCheckout: true };
  }
  const newPriceId = await resolveServerPriceId(params.targetPlan, params.billingInterval);
  if (!newPriceId) {
    throw new Error(
      `Price ID da Stripe n\xE3o configurado para ${params.targetPlan.toUpperCase()} (${params.billingInterval}).`
    );
  }
  const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  const currentItemId = stripeSub.items?.data?.[0]?.id;
  if (!currentItemId) {
    return { requiresCheckout: true };
  }
  const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    items: [
      {
        id: currentItemId,
        price: newPriceId
      }
    ],
    cancel_at_period_end: false,
    proration_behavior: "create_prorations",
    metadata: {
      userId: String(params.dbUser.id),
      plan: params.targetPlan,
      billingInterval: params.billingInterval
    }
  });
  await syncSubscriptionFromStripeObject(updated, params.dbUser.id);
  const refreshed = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  return { requiresCheckout: false, subscription: refreshed };
}
async function setStripeSubscriptionCancelAtPeriodEnd(params) {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error("STRIPE_SECRET_KEY n\xE3o configurada no servidor.");
  }
  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  if (!sub.stripeSubscriptionId) {
    throw new Error("Voc\xEA n\xE3o possui uma assinatura Stripe paga ativa para cancelar ou reativar.");
  }
  const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    cancel_at_period_end: params.cancelAtPeriodEnd
  });
  await syncSubscriptionFromStripeObject(updated, params.dbUser.id);
  return getOrCreateUserSubscriptionRow(params.dbUser.id);
}
async function getUserBillingSummary(userId) {
  const sub = await getOrCreateUserSubscriptionRow(userId);
  const effective = computeEffectivePlanFromSubscription(sub);
  const payments = await db.select().from(paymentHistory).where(eq7(paymentHistory.userId, userId)).orderBy(desc4(paymentHistory.createdAt)).limit(30);
  return {
    subscription: {
      id: sub.id,
      plan: normalizePlanId(sub.plan),
      effectivePlan: effective.effectivePlan,
      billingInterval: sub.billingInterval,
      status: effective.isExpired && sub.plan !== "free" ? "expired" : sub.status,
      stripeCustomerLinked: Boolean(sub.stripeCustomerId),
      hasStripeSubscription: Boolean(sub.stripeSubscriptionId),
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      updatedAt: sub.updatedAt
    },
    payments
  };
}
async function getCheckoutStatusForUser(params) {
  const summary = await getUserBillingSummary(params.dbUser.id);
  const sub = summary.subscription;
  const webhookConfirmed = (sub.effectivePlan === "pro" || sub.effectivePlan === "ultra") && (sub.status === "active" || sub.status === "trialing");
  let sessionStatus = null;
  let paymentStatus = null;
  let sessionMode = null;
  if (params.sessionId) {
    const stripe = getStripeClient();
    if (stripe) {
      try {
        const session = await stripe.checkout.sessions.retrieve(params.sessionId);
        const matchesUser = session.client_reference_id === String(params.dbUser.id) || session.metadata?.userId === String(params.dbUser.id);
        if (matchesUser) {
          sessionStatus = session.status || null;
          paymentStatus = session.payment_status || null;
          sessionMode = session.mode || null;
        }
      } catch {
      }
    }
  }
  return {
    webhookConfirmed,
    sessionStatus,
    paymentStatus,
    sessionMode,
    ...summary
  };
}
function readInvoiceSubscriptionId(invoice) {
  const raw = invoice;
  const top = raw.subscription;
  if (typeof top === "string") return top;
  if (top && typeof top === "object" && top.id) return top.id;
  const nested = raw.parent?.subscription_details?.subscription;
  if (typeof nested === "string") return nested;
  if (nested && typeof nested === "object" && nested.id) return nested.id;
  return null;
}
function readInvoicePeriod(invoice) {
  const firstLine = invoice.lines?.data?.[0];
  if (firstLine?.period?.start || firstLine?.period?.end) {
    return {
      periodStart: firstLine.period.start ? new Date(firstLine.period.start * 1e3) : null,
      periodEnd: firstLine.period.end ? new Date(firstLine.period.end * 1e3) : null
    };
  }
  return {
    periodStart: invoice.period_start ? new Date(invoice.period_start * 1e3) : null,
    periodEnd: invoice.period_end ? new Date(invoice.period_end * 1e3) : null
  };
}
async function handleStripeWebhookEvent(params) {
  const webhookSecret = params.webhookSecretOverride || getStripeWebhookSecret();
  const stripe = params.stripeClientOverride || getStripeClient();
  if (!webhookSecret) {
    throw new Error("STRIPE_WEBHOOK_SECRET n\xE3o configurado no servidor.");
  }
  if (!stripe) {
    throw new Error("STRIPE_SECRET_KEY n\xE3o configurada no servidor.");
  }
  const event = stripe.webhooks.constructEvent(params.rawBody, params.signature, webhookSecret);
  const insertedLock = await db.insert(stripeWebhookEvents).values({
    stripeEventId: event.id,
    eventType: event.type,
    payloadSummary: {
      livemode: event.livemode,
      created: event.created
    }
  }).onConflictDoNothing({ target: stripeWebhookEvents.stripeEventId }).returning({ id: stripeWebhookEvents.id });
  if (insertedLock.length === 0) {
    return {
      received: true,
      duplicate: true,
      eventType: event.type,
      eventId: event.id
    };
  }
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id || "";
        const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id || "";
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId: session.metadata?.userId || session.client_reference_id
        });
        if (userId && customerId) {
          const existing = await getOrCreateUserSubscriptionRow(userId);
          await db.update(subscriptions).set({
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId || existing.stripeSubscriptionId,
            updatedAt: /* @__PURE__ */ new Date()
          }).where(eq7(subscriptions.userId, userId));
          if (subscriptionId) {
            try {
              const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
              await syncSubscriptionFromStripeObject(stripeSub, userId);
            } catch {
              if (session.payment_status === "paid" && session.metadata?.plan) {
                const plan = normalizePlanId(session.metadata.plan);
                const billingInterval = session.metadata.billingInterval === "annual" ? "annual" : "monthly";
                await db.update(subscriptions).set({
                  plan,
                  billingInterval,
                  status: "active",
                  updatedAt: /* @__PURE__ */ new Date()
                }).where(eq7(subscriptions.userId, userId));
              }
            }
          }
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const stripeSub = event.data.object;
        await syncSubscriptionFromStripeObject(stripeSub);
        break;
      }
      case "invoice.paid": {
        const invoice = event.data.object;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id || "";
        const subscriptionId = readInvoiceSubscriptionId(invoice);
        const rawInv = invoice;
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId: rawInv.parent?.subscription_details?.metadata?.userId || invoice.lines?.data?.[0]?.metadata?.userId
        });
        if (userId && invoice.id) {
          const paidAtUnix = invoice.status_transitions?.paid_at || Math.floor(Date.now() / 1e3);
          await db.insert(paymentHistory).values({
            userId,
            stripeInvoiceId: invoice.id,
            amount: invoice.amount_paid ?? invoice.amount_due ?? 0,
            currency: (invoice.currency || "brl").toLowerCase(),
            status: "paid",
            invoiceUrl: invoice.hosted_invoice_url || "",
            failureReason: "",
            paidAt: new Date(paidAtUnix * 1e3)
          }).onConflictDoUpdate({
            target: paymentHistory.stripeInvoiceId,
            set: {
              amount: invoice.amount_paid ?? invoice.amount_due ?? 0,
              status: "paid",
              invoiceUrl: invoice.hosted_invoice_url || "",
              failureReason: "",
              paidAt: new Date(paidAtUnix * 1e3)
            }
          });
          const { periodStart, periodEnd } = readInvoicePeriod(invoice);
          const priceObj = invoice.lines?.data?.[0]?.pricing?.price_details?.price;
          const linePriceId = typeof priceObj === "string" ? priceObj : typeof invoice.lines?.data?.[0]?.price === "object" ? invoice.lines?.data?.[0]?.price?.id || "" : "";
          const mapped = linePriceId ? await resolvePlanFromPriceId(linePriceId) : null;
          const existingSub = await getOrCreateUserSubscriptionRow(userId);
          await db.update(subscriptions).set({
            status: "active",
            ...subscriptionId ? { stripeSubscriptionId: subscriptionId } : {},
            ...linePriceId ? { stripePriceId: linePriceId } : {},
            ...mapped ? { plan: mapped.plan, billingInterval: mapped.billingInterval } : {},
            ...periodStart ? { currentPeriodStart: periodStart } : {},
            ...periodEnd ? { currentPeriodEnd: periodEnd } : {},
            updatedAt: /* @__PURE__ */ new Date()
          }).where(eq7(subscriptions.userId, existingSub.userId));
        }
        break;
      }
      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id || "";
        const rawInv = invoice;
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId: rawInv.parent?.subscription_details?.metadata?.userId || invoice.lines?.data?.[0]?.metadata?.userId
        });
        if (userId && invoice.id) {
          const failureReason = invoice.last_finalization_error?.message || "Pagamento recusado ou cart\xE3o expirado na renova\xE7\xE3o.";
          await db.insert(paymentHistory).values({
            userId,
            stripeInvoiceId: invoice.id,
            amount: invoice.amount_due ?? 0,
            currency: (invoice.currency || "brl").toLowerCase(),
            status: "failed",
            invoiceUrl: invoice.hosted_invoice_url || "",
            failureReason: failureReason.slice(0, 300),
            paidAt: null
          }).onConflictDoUpdate({
            target: paymentHistory.stripeInvoiceId,
            set: {
              status: "failed",
              failureReason: failureReason.slice(0, 300),
              invoiceUrl: invoice.hosted_invoice_url || ""
            }
          });
          await db.update(subscriptions).set({
            status: "past_due",
            updatedAt: /* @__PURE__ */ new Date()
          }).where(eq7(subscriptions.userId, userId));
          await db.insert(notifications).values({
            userId,
            title: "Falha no pagamento da assinatura",
            body: "A cobran\xE7a da sua assinatura falhou. Atualize seu cart\xE3o no Portal do Cliente em KASH Premium.",
            kind: "billing",
            linkView: "premium"
          }).catch(() => void 0);
        }
        break;
      }
      default:
        break;
    }
    return {
      received: true,
      eventType: event.type,
      eventId: event.id
    };
  } catch (err) {
    await db.delete(stripeWebhookEvents).where(eq7(stripeWebhookEvents.stripeEventId, event.id)).catch(() => void 0);
    throw err;
  }
}

// src/lib/platformModules.ts
import { and as and6, desc as desc5, eq as eq8, lte } from "drizzle-orm";
init_schema();
var DEFAULT_AGENT_TEMPLATES = [
  {
    name: "Arquiteto de Solu\xE7\xF5es",
    role: "Planejamento & Arquitetura",
    description: "Estrutura requisitos, arquitetura modular, modelo de dados e plano de execu\xE7\xE3o t\xE9cnica.",
    systemPrompt: "Voc\xEA \xE9 o Arquiteto de Solu\xE7\xF5es da KASH IA. Quebre o objetivo em requisitos claros, arquitetura, riscos de seguran\xE7a e especifica\xE7\xF5es objetivas para os pr\xF3ximos agentes.",
    modelId: "gemini-4-hydrogen",
    allowedTools: ["web_search", "create_project_plan", "generate_diagram"],
    accentColor: "blue"
  },
  {
    name: "Engenheiro Full-Stack",
    role: "Implementa\xE7\xE3o & C\xF3digo",
    description: "Desenvolve sistemas, interfaces web, documentos e projetos empacotados em ZIP.",
    systemPrompt: "Voc\xEA \xE9 o Engenheiro Full-Stack da KASH IA. Transforme especifica\xE7\xF5es em c\xF3digo funcional completo ou arquivos reais usando `create_project`, `generate_document` e `execute_code_sandbox`.",
    modelId: "gemini-4-hydrogen",
    allowedTools: ["create_project", "generate_document", "execute_code_sandbox", "workspace_file_manager"],
    accentColor: "emerald"
  },
  {
    name: "Revisor & Seguran\xE7a",
    role: "Auditoria & Qualidade",
    description: "Revisa entregas buscando bugs, falhas de valida\xE7\xE3o, seguran\xE7a e melhorias pr\xE1ticas.",
    systemPrompt: "Voc\xEA \xE9 o Revisor T\xE9cnico e de Seguran\xE7a da KASH IA. Revise criticamente a entrega anterior, verifique valida\xE7\xE3o de entradas, tratamento de erros, clareza e apresente um parecer objetivo e acion\xE1vel.",
    modelId: "gemini-4-hydrogen",
    allowedTools: ["execute_code_sandbox", "smart_calculator", "web_search"],
    accentColor: "amber"
  }
];
async function ensureUserDefaultAgents(userId) {
  const existing = await db.select().from(agents).where(eq8(agents.userId, userId)).orderBy(agents.id);
  if (existing.length > 0) return existing;
  const inserted = await db.insert(agents).values(
    DEFAULT_AGENT_TEMPLATES.map((tpl) => ({
      userId,
      name: tpl.name,
      role: tpl.role,
      description: tpl.description,
      systemPrompt: tpl.systemPrompt,
      modelId: tpl.modelId,
      allowedTools: tpl.allowedTools,
      accentColor: tpl.accentColor
    }))
  ).returning();
  return inserted;
}
var OFFICIAL_MARKETPLACE_CATALOG = [
  {
    slug: "kash-agent-product-manager",
    title: "Gerente de Produto KASH",
    description: "Agente especializado em PRDs, prioriza\xE7\xE3o de roadmap, m\xE9tricas e exporta\xE7\xE3o de cronogramas em XLSX/PDF.",
    kind: "agent",
    category: "Neg\xF3cios & Produto",
    configJson: {
      name: "Gerente de Produto KASH",
      role: "Estrat\xE9gia & Roadmap",
      systemPrompt: "Atue como Product Manager s\xEAnior. Estruture objetivos, escopo MVP, m\xE9tricas de sucesso e gere planos export\xE1veis em XLSX ou PDF quando \xFAtil.",
      modelId: "gemini-4-hydrogen",
      allowedTools: ["create_project_plan", "generate_document", "web_search"],
      accentColor: "violet"
    }
  },
  {
    slug: "kash-agent-data-analyst",
    title: "Analista Financeiro e Dados",
    description: "Analisa planilhas XLSX/CSV, realiza c\xE1lculos exatos com juros compostos e gera relat\xF3rios executivos.",
    kind: "agent",
    category: "Finan\xE7as & Dados",
    configJson: {
      name: "Analista de Dados KASH",
      role: "BI & Finan\xE7as",
      systemPrompt: "Atue como analista quantitativo. Sempre use `smart_calculator` para n\xFAmeros exatos e `generate_document` (xlsx/pdf) para entregar relat\xF3rios audit\xE1veis.",
      modelId: "gemini-4-hydrogen",
      allowedTools: ["smart_calculator", "generate_document", "execute_code_sandbox"],
      accentColor: "emerald"
    }
  },
  {
    slug: "kash-agent-ui-designer",
    title: "Designer de Interfaces & Marca",
    description: "Cria prot\xF3tipos HTML responsivos, banners, logotipos e diretrizes visuais completas.",
    kind: "agent",
    category: "Design & Web",
    configJson: {
      name: "Designer UI KASH",
      role: "Design & Prot\xF3tipos",
      systemPrompt: "Atue como Designer UI/UX s\xEAnior. Crie prot\xF3tipos HTML/CSS modernos no Studio e artes ou logos com `generate_image`.",
      modelId: "gemini-4-hydrogen",
      allowedTools: ["create_project", "generate_image", "generate_diagram"],
      accentColor: "blue"
    }
  },
  {
    slug: "kash-agent-codex-fullstack",
    title: "Engenheiro Codex Full-Stack",
    description: "Desenvolve aplica\xE7\xF5es completas, APIs, scripts TypeScript e empacota projetos em ZIP com valida\xE7\xE3o.",
    kind: "agent",
    category: "Engenharia & C\xF3digo",
    configJson: {
      name: "Engenheiro Codex KASH",
      role: "Arquitetura & C\xF3digo",
      systemPrompt: "Atue como Engenheiro de Software S\xEAnior. Produza c\xF3digo completo, modular, seguro e test\xE1vel, usando `create_project` ou `execute_code_sandbox` sempre que solicitado.",
      modelId: "gemini-4-hydrogen",
      allowedTools: ["create_project", "execute_code_sandbox", "workspace_file_manager"],
      accentColor: "blue"
    }
  },
  {
    slug: "kash-auto-daily-briefing",
    title: "Briefing Di\xE1rio de Tecnologia",
    description: "Automa\xE7\xE3o agendada que pesquisa novidades de tecnologia e IA na web e envia um resumo nos Lembretes.",
    kind: "automation",
    category: "Monitoramento",
    configJson: {
      name: "Briefing Di\xE1rio de Tecnologia",
      description: "Resumo autom\xE1tico das principais atualiza\xE7\xF5es em tecnologia e desenvolvimento.",
      prompt: "Pesquise na web as 5 principais not\xEDcias recentes de tecnologia e desenvolvimento de software hoje e monte um resumo executivo curto com links.",
      scheduleType: "daily",
      intervalMinutes: 1440,
      modelId: "gemini-4-hydrogen"
    }
  },
  {
    slug: "kash-auto-fx-summary",
    title: "Radar Di\xE1rio D\xF3lar & Mercado",
    description: "Consulta fontes financeiras e resume varia\xE7\xF5es de c\xE2mbio, juros e mercado em linguagem direta.",
    kind: "automation",
    category: "Finan\xE7as & Dados",
    configJson: {
      name: "Radar D\xF3lar & Mercado",
      description: "Acompanhamento autom\xE1tico de c\xE2mbio e indicadores econ\xF4micos.",
      prompt: "Pesquise a cota\xE7\xE3o atual do D\xF3lar (USD/BRL), Euro (EUR/BRL) e principais destaques econ\xF4micos de hoje e gere um boletim curto e objetivo.",
      scheduleType: "daily",
      intervalMinutes: 1440,
      modelId: "gemini-4-hydrogen"
    }
  },
  {
    slug: "kash-connect-open-meteo",
    title: "Open-Meteo Clima ao Vivo",
    description: "Integra\xE7\xE3o KASH Connect pronta para consultar previs\xE3o do tempo e temperatura atual via API REST p\xFAblica.",
    kind: "integration",
    category: "APIs & Clima",
    configJson: {
      name: "Open-Meteo Clima (SP)",
      providerType: "rest_api",
      endpointUrl: "https://api.open-meteo.com/v1/forecast?latitude=-23.5505&longitude=-46.6333&current_weather=true",
      httpMethod: "GET",
      description: "Retorna temperatura atual, velocidade do vento e condi\xE7\xF5es clim\xE1ticas em JSON sem precisar de chave."
    }
  },
  {
    slug: "kash-connect-frankfurter-fx",
    title: "Frankfurter C\xE2mbio USD/BRL",
    description: "Conector REST oficial do Banco Central Europeu para consultar cota\xE7\xF5es USD, BRL e EUR em tempo real.",
    kind: "integration",
    category: "Finan\xE7as & C\xE2mbio",
    configJson: {
      name: "C\xE2mbio USD \u2192 BRL/EUR",
      providerType: "rest_api",
      endpointUrl: "https://api.frankfurter.app/latest?from=USD&to=BRL,EUR",
      httpMethod: "GET",
      description: "Consulta taxa de c\xE2mbio atualizada entre D\xF3lar, Real e Euro."
    }
  },
  {
    slug: "kash-connect-viacep",
    title: "ViaCEP Consulta de Endere\xE7os",
    description: "API p\xFAblica brasileira para validar e consultar logradouro, bairro, cidade e UF a partir de um CEP.",
    kind: "integration",
    category: "Utilidades Brasil",
    configJson: {
      name: "ViaCEP Endere\xE7os",
      providerType: "rest_api",
      endpointUrl: "https://viacep.com.br/ws/01001000/json/",
      httpMethod: "GET",
      description: "Consulta dados completos de CEP brasileiro em formato JSON."
    }
  },
  {
    slug: "kash-ext-prompt-architect",
    title: "Pacote Arquiteto de Prompts Pro",
    description: "Extens\xE3o de prompts avan\xE7ados salva na sua Mem\xF3ria de Longo Prazo para respostas de n\xEDvel especialista.",
    kind: "prompt_pack",
    category: "Engenharia de Prompts",
    configJson: {
      memoryContent: "Ao criar prompts ou arquiteturas complexas, sempre especifique: Contexto, Papel, Restri\xE7\xF5es, Formato de Sa\xEDda e Crit\xE9rios de Verifica\xE7\xE3o.",
      category: "preferencia",
      projectName: "Engenharia de Prompts"
    }
  },
  {
    slug: "kash-ext-senior-code-review",
    title: "Pacote Revis\xE3o de C\xF3digo S\xEAnior",
    description: "Instru\xE7\xE3o permanente para respostas t\xE9cnicas focadas em seguran\xE7a, tipagem forte e c\xF3digo sem placeholders.",
    kind: "prompt_pack",
    category: "Engenharia & C\xF3digo",
    configJson: {
      memoryContent: "Em respostas de programa\xE7\xE3o: entregue c\xF3digo completo sem TODOs, valide entradas e permiss\xF5es no servidor, trate erros explicitamente e evite depend\xEAncias desnecess\xE1rias.",
      category: "projeto",
      projectName: "Engenharia de Software"
    }
  }
];
var marketplaceSeeded = false;
async function ensureOfficialMarketplaceItems() {
  if (!marketplaceSeeded) {
    for (const item of OFFICIAL_MARKETPLACE_CATALOG) {
      await db.insert(marketplaceItems).values({
        slug: item.slug,
        authorUserId: null,
        authorName: "KASH Oficial",
        title: item.title,
        description: item.description,
        kind: item.kind,
        category: item.category,
        configJson: item.configJson,
        isOfficial: true,
        published: true
      }).onConflictDoNothing();
    }
    marketplaceSeeded = true;
  }
  return await db.select().from(marketplaceItems).where(eq8(marketplaceItems.published, true)).orderBy(desc5(marketplaceItems.isOfficial), desc5(marketplaceItems.installCount));
}
async function runAgentCollaborationPipeline(params) {
  const startedAt = Date.now();
  const quota = await checkUserQuota(params.userId, "agent");
  if (!quota.allowed) {
    throw new Error(quota.reason || "Cota de agentes atingida.");
  }
  const allUserAgents = await ensureUserDefaultAgents(params.userId);
  const selectedAgents = params.agentIds.map((id) => allUserAgents.find((a) => a.id === id)).filter((a) => Boolean(a)).slice(0, 4);
  if (selectedAgents.length === 0) {
    throw new Error("Selecione ao menos um agente v\xE1lido para executar.");
  }
  const [dbUser] = await db.select().from(users).where(eq8(users.id, params.userId)).limit(1);
  const steps = [];
  const savedFiles = [];
  let runningContext = "";
  for (let idx = 0; idx < selectedAgents.length; idx += 1) {
    const ag = selectedAgents[idx];
    const stepStart = Date.now();
    params.onStepStart?.({
      agentId: ag.id,
      agentName: ag.name,
      role: ag.role,
      index: idx + 1,
      total: selectedAgents.length
    });
    const stepPrompt = idx === 0 ? `OBJETIVO DO PROJETO:
${params.goal}

Execute sua parte como ${ag.name} (${ag.role}).` : `OBJETIVO ORIGINAL:
${params.goal}

ENTREGAS DOS AGENTES ANTERIORES:
${runningContext}

Agora execute sua etapa como ${ag.name} (${ag.role}), refinando, implementando ou validando o trabalho anterior.`;
    const systemInstruction = [
      `Voc\xEA est\xE1 operando como o agente "${ag.name}" (${ag.role}) dentro do sistema multi-agente KASH AGENTS.`,
      ag.systemPrompt,
      params.projectName ? `Projeto ativo: ${params.projectName}.` : "",
      ag.allowedTools.length ? `Ferramentas preferenciais autorizadas para este agente: ${ag.allowedTools.join(", ")}.` : "",
      "Entregue sua contribui\xE7\xE3o de forma estruturada, pr\xE1tica e completa em portugu\xEAs brasileiro."
    ].filter(Boolean).join("\n\n");
    const collectedSources = /* @__PURE__ */ new Map();
    const collectedImages = [];
    const stepSavedFiles = [];
    const toolCtx = {
      userId: params.userId,
      conversationId: 0,
      projectTitle: params.projectName || `Agentes \xB7 ${ag.name}`,
      modelId: ag.modelId,
      attachments: [],
      collectedSources,
      collectedImages,
      collectedSavedFiles: stepSavedFiles,
      onToolEvent: params.onToolEvent,
      onFileCreated: (f) => {
        savedFiles.push(f);
        params.onFileCreated?.(f);
      }
    };
    try {
      let modelCfg = resolveUniversalModel(ag.modelId);
      const modelAccess = await checkModelAccess(params.userId, modelCfg.id);
      if (!modelAccess.allowed) {
        modelCfg = resolveUniversalModel("gemini-4-hydrogen");
      }
      const result = await runUniversalChatWithTools({
        modelCfg,
        effectiveThinkingLevel: modelCfg.thinkingLevel,
        systemInstruction,
        history: [{ role: "user", content: stepPrompt, attachments: [] }],
        enableGoogleSearch: modelCfg.supportsSearch,
        toolCtx,
        onChunk: () => void 0
      });
      const stepResult = {
        agentId: ag.id,
        agentName: ag.name,
        role: ag.role,
        modelId: result.providerUsed || modelCfg.id,
        output: result.fullText || "Etapa conclu\xEDda.",
        durationMs: Date.now() - stepStart,
        status: "completed"
      };
      steps.push(stepResult);
      params.onStepComplete?.(stepResult);
      runningContext += `

--- [${ag.name} \xB7 ${ag.role}] ---
${stepResult.output.slice(0, 6e3)}`;
      await recordUsageLog({
        userId: params.userId,
        actionType: "agent",
        modelId: result.providerUsed || modelCfg.id,
        inputTokens: estimateTokens(systemInstruction + stepPrompt),
        outputTokens: estimateTokens(stepResult.output),
        detail: `Agente: ${ag.name}`
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao executar agente.";
      const stepResult = {
        agentId: ag.id,
        agentName: ag.name,
        role: ag.role,
        modelId: ag.modelId,
        output: `Falha nesta etapa: ${msg}`,
        durationMs: Date.now() - stepStart,
        status: "error"
      };
      steps.push(stepResult);
      params.onStepComplete?.(stepResult);
    }
  }
  const finalSummary = steps[steps.length - 1]?.output || "";
  const hasAnySuccess = steps.some((s) => s.status === "completed");
  const [runRow] = await db.insert(agentRuns).values({
    userId: params.userId,
    goal: params.goal,
    projectName: params.projectName || "",
    agentIds: selectedAgents.map((a) => a.id),
    steps,
    finalSummary,
    status: hasAnySuccess ? "completed" : "error",
    durationMs: Date.now() - startedAt
  }).returning();
  return { run: runRow, steps, savedFiles };
}
async function executeSingleAutomation(automationId, userId) {
  const whereClause = typeof userId === "number" ? and6(eq8(automations.id, automationId), eq8(automations.userId, userId)) : eq8(automations.id, automationId);
  const [auto] = await db.select().from(automations).where(whereClause).limit(1);
  if (!auto) throw new Error("Automa\xE7\xE3o n\xE3o encontrada.");
  const startedAt = Date.now();
  const quota = await checkUserQuota(auto.userId, "automation");
  if (!quota.allowed) {
    const [runErr] = await db.insert(automationRuns).values({
      automationId: auto.id,
      userId: auto.userId,
      status: "error",
      errorMessage: quota.reason || "Cota atingida.",
      durationMs: 0
    }).returning();
    return { automation: auto, run: runErr };
  }
  const [dbUser] = await db.select().from(users).where(eq8(users.id, auto.userId)).limit(1);
  let systemInstruction = "Voc\xEA \xE9 o executor de automa\xE7\xF5es da KASH IA. Execute a tarefa agendada de forma objetiva, verific\xE1vel e clara em portugu\xEAs brasileiro.";
  if (auto.agentId) {
    const [ag] = await db.select().from(agents).where(and6(eq8(agents.id, auto.agentId), eq8(agents.userId, auto.userId))).limit(1);
    if (ag) {
      systemInstruction = `Voc\xEA est\xE1 executando a automa\xE7\xE3o "${auto.name}" como o agente ${ag.name} (${ag.role}).
${ag.systemPrompt}`;
    }
  }
  const toolCtx = {
    userId: auto.userId,
    conversationId: 0,
    projectTitle: auto.projectName || `Automa\xE7\xE3o \xB7 ${auto.name}`,
    modelId: auto.modelId,
    attachments: [],
    collectedSources: /* @__PURE__ */ new Map(),
    collectedImages: [],
    collectedSavedFiles: []
  };
  try {
    let modelCfg = resolveUniversalModel(auto.modelId);
    const modelAccess = await checkModelAccess(auto.userId, modelCfg.id);
    if (!modelAccess.allowed) {
      modelCfg = resolveUniversalModel("gemini-4-hydrogen");
    }
    let linkedIntegrationMeta = null;
    let integrationContextBlock = "";
    if (auto.integrationId) {
      const { integrations: integrationsTable } = await Promise.resolve().then(() => (init_schema(), schema_exports));
      const [integ] = await db.select().from(integrationsTable).where(
        and6(
          eq8(integrationsTable.id, auto.integrationId),
          eq8(integrationsTable.userId, auto.userId)
        )
      ).limit(1);
      if (integ) {
        linkedIntegrationMeta = {
          id: integ.id,
          name: integ.name,
          method: integ.httpMethod.toUpperCase(),
          providerType: integ.providerType
        };
        if (linkedIntegrationMeta.method === "GET" || linkedIntegrationMeta.providerType === "rss") {
          try {
            const preRes = await executeIntegrationRequest({
              integrationId: integ.id,
              userId: auto.userId
            });
            integrationContextBlock = `

DADOS AO VIVO DA INTEGRA\xC7\xC3O "${integ.name}" (${preRes.statusText}):
${preRes.bodyPreview.slice(0, 5e3)}`;
          } catch (intErr) {
            integrationContextBlock = `

AVISO: Falha ao consultar integra\xE7\xE3o "${integ.name}": ${intErr instanceof Error ? intErr.message : "erro desconhecido"}`;
          }
        }
      }
    }
    const result = await runUniversalChatWithTools({
      modelCfg,
      effectiveThinkingLevel: modelCfg.thinkingLevel,
      systemInstruction,
      history: [{ role: "user", content: `${auto.prompt}${integrationContextBlock}`, attachments: [] }],
      enableGoogleSearch: modelCfg.supportsSearch,
      toolCtx,
      onChunk: () => void 0
    });
    let webhookNote = "";
    if (auto.integrationId && linkedIntegrationMeta && linkedIntegrationMeta.method !== "GET" && linkedIntegrationMeta.providerType !== "rss") {
      try {
        const whRes = await executeIntegrationRequest({
          integrationId: auto.integrationId,
          userId: auto.userId,
          payload: {
            automation: auto.name,
            output: result.fullText.slice(0, 4e3),
            executedAt: (/* @__PURE__ */ new Date()).toISOString()
          }
        });
        webhookNote = `

---
Webhook **${linkedIntegrationMeta.name}**: HTTP ${whRes.status} (${whRes.durationMs} ms)`;
      } catch (intErr) {
        webhookNote = `

---
Webhook **${linkedIntegrationMeta.name}**: falha (${intErr instanceof Error ? intErr.message : "erro"})`;
        console.warn("Webhook de automa\xE7\xE3o falhou:", intErr);
      }
    }
    const finalOutputText = `${result.fullText}${webhookNote}`.trim();
    const durationMs = Date.now() - startedAt;
    const nextRunAt = auto.scheduleType === "once" || auto.scheduleType === "manual" ? null : new Date(
      Date.now() + Math.max(5, auto.scheduleType === "daily" ? 1440 : auto.intervalMinutes || 60) * 60 * 1e3
    );
    const nextStatus = auto.scheduleType === "once" ? "completed" : auto.status === "paused" ? "paused" : "active";
    const [updatedAuto] = await db.update(automations).set({
      lastRunAt: /* @__PURE__ */ new Date(),
      nextRunAt,
      status: nextStatus,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq8(automations.id, auto.id)).returning();
    const [runRow] = await db.insert(automationRuns).values({
      automationId: auto.id,
      userId: auto.userId,
      status: "success",
      outputText: finalOutputText.slice(0, 12e3),
      durationMs
    }).returning();
    await db.insert(notifications).values({
      userId: auto.userId,
      title: `Automa\xE7\xE3o conclu\xEDda: ${auto.name}`,
      body: finalOutputText.slice(0, 260),
      kind: "automation",
      linkView: "automation"
    });
    await recordUsageLog({
      userId: auto.userId,
      actionType: "automation",
      modelId: result.providerUsed || modelCfg.id,
      inputTokens: estimateTokens(systemInstruction + auto.prompt),
      outputTokens: estimateTokens(result.fullText),
      detail: `Automa\xE7\xE3o: ${auto.name}`
    });
    return { automation: updatedAuto, run: runRow };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro na execu\xE7\xE3o da automa\xE7\xE3o.";
    const [runRow] = await db.insert(automationRuns).values({
      automationId: auto.id,
      userId: auto.userId,
      status: "error",
      errorMessage: msg,
      durationMs: Date.now() - startedAt
    }).returning();
    await db.update(automations).set({
      lastRunAt: /* @__PURE__ */ new Date(),
      nextRunAt: auto.scheduleType === "once" || auto.scheduleType === "manual" ? null : new Date(Date.now() + Math.max(5, auto.intervalMinutes || 60) * 60 * 1e3),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq8(automations.id, auto.id));
    return { automation: auto, run: runRow };
  }
}
var schedulerTimer = null;
var schedulerRunning = false;
function startAutomationScheduler() {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      const now = /* @__PURE__ */ new Date();
      const dueList = await db.select().from(automations).where(and6(eq8(automations.status, "active"), lte(automations.nextRunAt, now))).limit(5);
      for (const item of dueList) {
        if (item.scheduleType === "manual") continue;
        await executeSingleAutomation(item.id);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isTransientPgError(err)) {
        console.warn(`Agendador KASH Automation aguardando reconex\xE3o SQL: ${msg}`);
      } else {
        console.error(`Erro no agendador KASH Automation: ${msg}`);
      }
    } finally {
      schedulerRunning = false;
    }
  }, 3e4);
}

// src/lib/liveVoiceWs.ts
import { Behavior, Modality, Type as Type4 } from "@google/genai";
import { WebSocketServer } from "ws";
function cleanUnusedCheck(str) {
  return str.replace(/\s+/g, " ").trim();
}
function attachLiveVoiceWebSocket(httpServer) {
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on("upgrade", async (req, socket, head) => {
    try {
      const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (parsed.pathname !== "/ws/live-voice") {
        return;
      }
      const authHeader = req.headers.authorization;
      const tokenFromHeader = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      const tokenFromQuery = (parsed.searchParams.get("token") || "").trim();
      const token = tokenFromHeader || tokenFromQuery;
      const user = await authenticateBearerToken(token);
      if (!user) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const quota = await checkUserQuota(user.id, "voice");
      if (!quota.allowed) {
        socket.write("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const voiceParam = parsed.searchParams.get("voice") || user.preferences?.voiceName || "Kore";
      const safeVoice = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"].includes(voiceParam) ? voiceParam : "Kore";
      wss.handleUpgrade(req, socket, head, (ws) => {
        void handleLiveVoiceConnection(ws, user.id, user.displayName, safeVoice);
      });
    } catch {
      socket.destroy();
    }
  });
}
async function handleLiveVoiceConnection(ws, userId, displayName, voiceName) {
  let closed = false;
  let totalTranscriptIn = "";
  let totalTranscriptOut = "";
  const sendJson = (payload) => {
    if (!closed && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };
  if (!process.env.GEMINI_API_KEY?.trim()) {
    sendJson({
      type: "error",
      message: "GEMINI_API_KEY n\xE3o configurada para o modo KASH Voice ao vivo."
    });
    ws.close(1011, "Missing API key");
    return;
  }
  let liveSession = null;
  try {
    const toolCtx = {
      userId,
      conversationId: 0,
      projectTitle: "KASH Voice Live",
      modelId: "gemini-3.8-live",
      attachments: [],
      collectedSources: /* @__PURE__ */ new Map(),
      collectedImages: [],
      collectedSavedFiles: []
    };
    liveSession = await ai.live.connect({
      model: "gemini-3.8-live",
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName }
          }
        },
        systemInstruction: `Voc\xEA \xE9 a KASH IA conversando em tempo real por voz com ${displayName}. Seja natural, cordial, claro e conciso em portugu\xEAs brasileiro. Criador: Melquis Souza (@melquiskk). Quando precisar de contas exatas, use smart_calculator; para fatos atuais da web, use web_search.`,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [
          {
            functionDeclarations: [
              {
                name: "smart_calculator",
                description: "Executa c\xE1lculos matem\xE1ticos exatos e porcentagens.",
                behavior: Behavior.NON_BLOCKING,
                parameters: {
                  type: Type4.OBJECT,
                  properties: {
                    expression: { type: Type4.STRING, description: "Express\xE3o matem\xE1tica" }
                  },
                  required: ["expression"]
                }
              },
              {
                name: "web_search",
                description: "Consulta fatos atuais na internet.",
                behavior: Behavior.NON_BLOCKING,
                parameters: {
                  type: Type4.OBJECT,
                  properties: {
                    query: { type: Type4.STRING, description: "Consulta de pesquisa" }
                  },
                  required: ["query"]
                }
              }
            ]
          }
        ]
      },
      callbacks: {
        onopen: () => {
          sendJson({ type: "ready", voiceName });
        },
        onmessage: (message) => {
          const sc = message.serverContent;
          if (sc?.interrupted) {
            sendJson({ type: "interrupted" });
          }
          if (sc?.inputTranscription?.text) {
            const t = sc.inputTranscription.text;
            totalTranscriptIn += ` ${t}`;
            sendJson({ type: "input_transcript", text: t });
          }
          if (sc?.outputTranscription?.text) {
            const t = sc.outputTranscription.text;
            totalTranscriptOut += ` ${t}`;
            sendJson({ type: "output_transcript", text: t });
          }
          const parts = sc?.modelTurn?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data && part.inlineData.mimeType?.startsWith("audio/")) {
              sendJson({
                type: "audio",
                dataBase64: part.inlineData.data,
                mimeType: part.inlineData.mimeType
              });
            }
          }
          if (sc?.turnComplete) {
            sendJson({ type: "turn_complete" });
          }
          if (message.toolCall?.functionCalls?.length && liveSession) {
            void (async () => {
              const responses = [];
              for (const fc of message.toolCall.functionCalls) {
                if (!fc.name) continue;
                const args = fc.args && typeof fc.args === "object" ? fc.args : {};
                const resTool = await executeKashTool(fc.name, args, toolCtx);
                responses.push({
                  id: fc.id,
                  name: fc.name,
                  response: { output: resTool.data }
                });
              }
              if (responses.length > 0 && !closed && liveSession) {
                liveSession.sendToolResponse({ functionResponses: responses });
              }
            })();
          }
        },
        onerror: (err) => {
          const msg = err?.message || "Erro na sess\xE3o Gemini Live.";
          sendJson({ type: "error", message: msg });
        },
        onclose: () => {
          if (!closed) {
            sendJson({ type: "closed" });
            ws.close();
          }
        }
      }
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel conectar ao KASH Voice ao vivo.";
    sendJson({ type: "error", message: msg });
    ws.close(1011, "Live API connection error");
    return;
  }
  ws.on("message", (raw) => {
    if (!liveSession || closed) return;
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "audio" && msg.dataBase64) {
        liveSession.sendRealtimeInput({
          audio: { data: msg.dataBase64, mimeType: "audio/pcm;rate=16000" }
        });
      } else if (msg.type === "audio_end") {
        liveSession.sendRealtimeInput({ audioStreamEnd: true });
      } else if (msg.type === "text" && msg.text?.trim()) {
        totalTranscriptIn += ` ${msg.text.trim()}`;
        liveSession.sendClientContent({
          turns: [{ role: "user", parts: [{ text: msg.text.trim() }] }],
          turnComplete: true
        });
      }
    } catch {
    }
  });
  ws.on("close", () => {
    closed = true;
    try {
      liveSession?.close();
    } catch {
    }
    const cleanIn = cleanUnusedCheck(totalTranscriptIn);
    const cleanOut = cleanUnusedCheck(totalTranscriptOut);
    if (cleanIn || cleanOut) {
      void recordUsageLog({
        userId,
        actionType: "voice",
        modelId: "gemini-3.8-live",
        inputTokens: estimateTokens(cleanIn || "voice_session"),
        outputTokens: estimateTokens(cleanOut || "voice_response"),
        detail: "Sess\xE3o KASH Voice ao vivo"
      }).catch(() => void 0);
    }
  });
}

// src/routes/platformRoutes.ts
import crypto3 from "node:crypto";
import { Router } from "express";
import { and as and7, desc as desc6, eq as eq9, sql as sql3 } from "drizzle-orm";
import JSZip2 from "jszip";
init_schema();
var platformRouter = Router();
platformRouter.use(requireAuth);
function resolveTrustedOrigin(req) {
  const configured = (process.env.APP_URL || "").trim();
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === "https:" || u.protocol === "http:") {
        return u.origin;
      }
    } catch {
    }
  }
  const rawHost = (req.get("x-forwarded-host") || req.get("host") || "").split(",")[0].trim();
  const rawProto = (req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
  const safeProto = rawProto === "http" ? "http" : "https";
  if (rawHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    return `${safeProto}://${rawHost}`;
  }
  return "https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app";
}
function computeNextRunAt(scheduleType, intervalMinutes) {
  if (scheduleType === "manual") return null;
  if (scheduleType === "daily") return new Date(Date.now() + 24 * 60 * 60 * 1e3);
  if (scheduleType === "once") return new Date(Date.now() + Math.max(1, intervalMinutes) * 60 * 1e3);
  return new Date(Date.now() + Math.max(5, intervalMinutes || 60) * 60 * 1e3);
}
function sanitizeFolderPath(raw) {
  const cleaned = String(raw || "/").replace(/\\/g, "/").split("/").filter((s) => s && s !== "." && s !== "..").join("/");
  return cleaned ? `/${cleaned}` : "/";
}
platformRouter.get("/plans", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [plans, currentPlan, billing, stats] = await Promise.all([
      getPlansWithLiveStripePricing(),
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id)
    ]);
    res.json({
      plans,
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats,
      stripeStatus: getStripeConfigStatus()
    });
  } catch (err) {
    console.error("Erro ao carregar planos KASH Premium:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel carregar planos e m\xE9tricas de consumo." });
  }
});
platformRouter.post("/subscription", (_req, res) => {
  return res.status(403).json({
    error: "Ativa\xE7\xE3o direta removida. Utilize o checkout oficial da Stripe em KASH Premium.",
    upgradeRequired: true
  });
});
platformRouter.post("/billing/checkout", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { plan, billingInterval } = req.body;
    if (plan !== "pro" && plan !== "ultra") {
      return res.status(400).json({ error: "Selecione um plano pago v\xE1lido (pro ou ultra)." });
    }
    if (billingInterval !== "monthly" && billingInterval !== "annual") {
      return res.status(400).json({ error: "Selecione um per\xEDodo v\xE1lido (monthly ou annual)." });
    }
    const origin = resolveTrustedOrigin(req);
    const session = await createStripeCheckoutSession({
      dbUser,
      plan,
      billingInterval,
      origin
    });
    res.json(session);
  } catch (err) {
    console.error("Erro ao criar sess\xE3o Stripe Checkout:", err);
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel iniciar o checkout Stripe."
    });
  }
});
platformRouter.get("/billing/checkout-status", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const sessionId = typeof req.query.session_id === "string" && req.query.session_id.trim() ? req.query.session_id.trim().slice(0, 200) : void 0;
    const status = await getCheckoutStatusForUser({ dbUser, sessionId });
    const [currentPlan, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserUsageStats(dbUser.id)
    ]);
    res.json({
      ...status,
      currentPlan,
      stats
    });
  } catch (err) {
    console.error("Erro ao consultar status do checkout:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel verificar o status da assinatura." });
  }
});
platformRouter.post("/billing/portal", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const origin = resolveTrustedOrigin(req);
    const portal = await createStripePortalSession({
      dbUser,
      returnUrl: `${origin}/?view=premium`
    });
    res.json(portal);
  } catch (err) {
    console.error("Erro ao abrir Stripe Customer Portal:", err);
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel abrir o Portal do Cliente Stripe."
    });
  }
});
platformRouter.post("/billing/change-plan", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { plan, billingInterval } = req.body;
    if (plan !== "pro" && plan !== "ultra") {
      return res.status(400).json({ error: "Selecione um plano pago v\xE1lido (pro ou ultra)." });
    }
    if (billingInterval !== "monthly" && billingInterval !== "annual") {
      return res.status(400).json({ error: "Selecione um per\xEDodo v\xE1lido (monthly ou annual)." });
    }
    const result = await changeStripeSubscriptionPlan({
      dbUser,
      targetPlan: plan,
      billingInterval
    });
    if (result.requiresCheckout) {
      const origin = resolveTrustedOrigin(req);
      const session = await createStripeCheckoutSession({
        dbUser,
        plan,
        billingInterval,
        origin
      });
      return res.json({ requiresCheckout: true, ...session });
    }
    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id)
    ]);
    res.json({
      requiresCheckout: false,
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats
    });
  } catch (err) {
    console.error("Erro ao alterar plano na Stripe:", err);
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel alterar o plano na Stripe."
    });
  }
});
platformRouter.post("/billing/cancel", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await setStripeSubscriptionCancelAtPeriodEnd({ dbUser, cancelAtPeriodEnd: true });
    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id)
    ]);
    res.json({
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel agendar o cancelamento."
    });
  }
});
platformRouter.post("/billing/reactivate", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await setStripeSubscriptionCancelAtPeriodEnd({ dbUser, cancelAtPeriodEnd: false });
    const [currentPlan, billing, stats] = await Promise.all([
      getOrCreateUserPlan(dbUser.id),
      getUserBillingSummary(dbUser.id),
      getUserUsageStats(dbUser.id)
    ]);
    res.json({
      currentPlan,
      subscription: billing.subscription,
      payments: billing.payments,
      stats
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel reativar a assinatura."
    });
  }
});
platformRouter.get("/projects", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [projRows, convRows, fileRows, memRows] = await Promise.all([
      db.select().from(projects).where(eq9(projects.userId, dbUser.id)).orderBy(desc6(projects.pinned), desc6(projects.updatedAt)),
      db.select({ id: conversations.id, projectName: conversations.projectName }).from(conversations).where(eq9(conversations.userId, dbUser.id)),
      db.select({ id: workspaceFiles.id, projectName: workspaceFiles.projectName, sizeBytes: workspaceFiles.sizeBytes }).from(workspaceFiles).where(eq9(workspaceFiles.userId, dbUser.id)),
      db.select({ id: memories.id, projectName: memories.projectName }).from(memories).where(eq9(memories.userId, dbUser.id))
    ]);
    const enriched = projRows.map((p) => {
      const filesForProj = fileRows.filter((f) => f.projectName === p.name);
      return {
        ...p,
        stats: {
          conversationsCount: convRows.filter((c) => c.projectName === p.name).length,
          filesCount: filesForProj.length,
          memoriesCount: memRows.filter((m) => m.projectName === p.name).length,
          totalBytes: filesForProj.reduce((acc, f) => acc + (f.sizeBytes || 0), 0)
        }
      };
    });
    res.json({ projects: enriched });
  } catch (err) {
    console.error("Erro ao listar projetos:", err);
    res.status(500).json({ error: "Falha ao carregar projetos do Workspace." });
  }
});
platformRouter.post("/projects", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { name, description, status, targetStack, instructions, tasks, pinned } = req.body;
    const safeName = sanitizeProjectName(name);
    if (!name?.trim()) {
      return res.status(400).json({ error: "Informe o nome do projeto." });
    }
    const safeTasks = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t.title === "string" && t.title.trim()).slice(0, 60).map((t) => ({
      id: typeof t.id === "string" && t.id ? t.id : crypto3.randomUUID(),
      title: t.title.trim().slice(0, 220),
      done: Boolean(t.done),
      priority: ["baixa", "media", "alta"].includes(t.priority) ? t.priority : "media"
    })) : [];
    const [created] = await db.insert(projects).values({
      userId: dbUser.id,
      name: safeName,
      description: typeof description === "string" ? description.trim().slice(0, 800) : "",
      status: ["ativo", "pausado", "concluido"].includes(status || "") ? status : "ativo",
      targetStack: typeof targetStack === "string" && targetStack.trim() ? targetStack.trim().slice(0, 120) : "Web / Full-Stack",
      instructions: typeof instructions === "string" ? instructions.trim().slice(0, 4e3) : "",
      tasks: safeTasks,
      pinned: Boolean(pinned)
    }).returning();
    res.status(201).json({ project: created });
  } catch (err) {
    console.error("Erro ao criar projeto:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel criar o projeto." });
  }
});
platformRouter.patch("/projects/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(projects).where(and7(eq9(projects.id, id), eq9(projects.userId, dbUser.id))).limit(1);
    if (!existing) return res.status(404).json({ error: "Projeto n\xE3o encontrado." });
    const { name, description, status, targetStack, instructions, tasks, pinned } = req.body;
    const nextTasks = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t.title === "string" && t.title.trim()).slice(0, 60).map((t) => ({
      id: typeof t.id === "string" && t.id ? t.id : crypto3.randomUUID(),
      title: t.title.trim().slice(0, 220),
      done: Boolean(t.done),
      priority: ["baixa", "media", "alta"].includes(t.priority) ? t.priority : "media"
    })) : existing.tasks;
    const [updated] = await db.update(projects).set({
      name: typeof name === "string" && name.trim() ? sanitizeProjectName(name) : existing.name,
      description: typeof description === "string" ? description.trim().slice(0, 800) : existing.description,
      status: ["ativo", "pausado", "concluido"].includes(status || "") ? status : existing.status,
      targetStack: typeof targetStack === "string" && targetStack.trim() ? targetStack.trim().slice(0, 120) : existing.targetStack,
      instructions: typeof instructions === "string" ? instructions.trim().slice(0, 4e3) : existing.instructions,
      tasks: nextTasks,
      pinned: typeof pinned === "boolean" ? pinned : existing.pinned,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and7(eq9(projects.id, id), eq9(projects.userId, dbUser.id))).returning();
    res.json({ project: updated });
  } catch (err) {
    console.error("Erro ao atualizar projeto:", err);
    res.status(500).json({ error: "Falha ao atualizar o projeto." });
  }
});
platformRouter.delete("/projects/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(projects).where(and7(eq9(projects.id, id), eq9(projects.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Projeto n\xE3o encontrado." });
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao excluir projeto:", err);
    res.status(500).json({ error: "Falha ao excluir projeto." });
  }
});
function guessStudioMime(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    html: "text/html;charset=utf-8",
    htm: "text/html;charset=utf-8",
    css: "text/css;charset=utf-8",
    js: "application/javascript;charset=utf-8",
    jsx: "text/javascript;charset=utf-8",
    ts: "application/typescript;charset=utf-8",
    tsx: "text/typescript;charset=utf-8",
    json: "application/json;charset=utf-8",
    md: "text/markdown;charset=utf-8",
    svg: "image/svg+xml",
    py: "text/x-python;charset=utf-8",
    txt: "text/plain;charset=utf-8"
  };
  return map[ext] || "text/plain;charset=utf-8";
}
function guessStudioLang(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    html: "html",
    htm: "html",
    css: "css",
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    json: "json",
    md: "markdown",
    svg: "svg",
    py: "python"
  };
  return map[ext] || "text";
}
function normalizeGeneratedStudioFiles(files, stack) {
  if (stack === "node") return files;
  const nextFiles = files.map((f) => ({ ...f }));
  const hasStylesCss = nextFiles.some((f) => /^styles\.css$/i.test(f.path));
  const hasAppJs = nextFiles.some((f) => /^app\.js$/i.test(f.path));
  const hasAppJsx = nextFiles.some((f) => /^app\.jsx$/i.test(f.path));
  const usesTailwind = nextFiles.some(
    (f) => /\bclass(?:Name)?=["'][^"']*\b(?:flex|grid|items-center|justify-between|bg-(?:slate|zinc|neutral|gray|blue|emerald|violet|indigo|red|amber|white|black)|px-\d|py-\d|p-\d|rounded-|space-[xy]-)/i.test(
      f.content
    )
  );
  for (const file of nextFiles) {
    if (/\.css$/i.test(file.path)) {
      if (!/box-sizing\s*:\s*border-box/i.test(file.content)) {
        file.content = [
          "*, *::before, *::after { box-sizing: border-box; }",
          "html, body { margin: 0; max-width: 100%; overflow-x: hidden; }",
          "img, video { max-width: 100%; height: auto; }",
          "svg:not([width]):not([class]) { width: 20px; height: 20px; }",
          "",
          file.content
        ].join("\n");
      }
    }
    if (/\.jsx$/i.test(file.path)) {
      file.content = file.content.replace(/^\s*import\s+[^;\n]+;?\s*$/gm, "").replace(/^\s*export\s+default\s+/gm, "const __DefaultApp = ").replace(/^\s*export\s+(?=function|const|class)/gm, "").trim();
      if (!/\buseState\b/.test(file.content.slice(0, 260)) && /\buseState\s*\(/.test(file.content)) {
        file.content = `const { useState, useEffect, useMemo, useRef, useCallback, createContext, useContext } = React;
${file.content}`;
      }
      if (!/ReactDOM\.(?:createRoot|render)/.test(file.content)) {
        file.content += '\n\nconst __KashRootEl = document.getElementById("root");\nif (__KashRootEl) {\n  const __Comp = typeof __DefaultApp !== "undefined" ? __DefaultApp : (typeof App !== "undefined" ? App : null);\n  if (__Comp) ReactDOM.createRoot(__KashRootEl).render(React.createElement(__Comp));\n}\n';
      }
    }
    if (/\.html?$/i.test(file.path)) {
      let html = file.content;
      if (!/<meta[^>]*name=["']viewport["']/i.test(html)) {
        const viewportTag = '<meta name="viewport" content="width=device-width, initial-scale=1.0" />';
        html = /<head[^>]*>/i.test(html) ? html.replace(/<head([^>]*)>/i, `<head$1>
  ${viewportTag}`) : `${viewportTag}
${html}`;
      }
      if (usesTailwind && !/cdn\.tailwindcss\.com/i.test(html)) {
        const twTag = '<script src="https://cdn.tailwindcss.com"></script>';
        html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${twTag}
</head>`) : `${twTag}
${html}`;
      }
      if (hasStylesCss && !/styles\.css/i.test(html)) {
        const linkTag = '<link rel="stylesheet" href="styles.css" />';
        html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `  ${linkTag}
</head>`) : `${linkTag}
${html}`;
      }
      if (hasAppJs && !/app\.js/i.test(html)) {
        const scriptTag = '<script src="app.js" defer></script>';
        html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `  ${scriptTag}
</body>`) : `${html}
${scriptTag}`;
      }
      if (hasAppJsx && !/app\.jsx/i.test(html)) {
        const jsxTag = '<script type="text/babel" src="App.jsx"></script>';
        html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `  ${jsxTag}
</body>`) : `${html}
${jsxTag}`;
      }
      file.content = html;
    }
  }
  return nextFiles;
}
function parseGeneratedAppPayload(rawText, fallbackProjectName) {
  const cleaned = String(rawText || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (!cleaned) return null;
  const candidates = [cleaned];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
  let fm;
  while ((fm = fenceRegex.exec(cleaned)) !== null) {
    if (fm[1]?.trim()) candidates.unshift(fm[1].trim());
  }
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }
  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      if (Array.isArray(parsed?.files) && parsed.files.length > 0) {
        const cleanFiles = parsed.files.filter(
          (f) => f && typeof (f.path || f.filename || f.name) === "string" && f.content !== void 0 && f.content !== null
        ).slice(0, 24).map((f) => ({
          path: sanitizeFilename(String(f.path || f.filename || f.name || "index.html")),
          content: typeof f.content === "string" ? f.content : String(f.content ?? "")
        }));
        if (cleanFiles.length > 0) {
          const entry = cleanFiles.find((f) => f.path === parsed.entryFile)?.path || cleanFiles.find((f) => /index\.html?$/i.test(f.path))?.path || cleanFiles[0].path;
          return {
            projectName: sanitizeProjectName(parsed.projectName || fallbackProjectName),
            summary: String(parsed.summary || "Aplicativo gerado no KASH Studio."),
            entryFile: entry,
            files: cleanFiles
          };
        }
      }
    } catch {
    }
  }
  const inlineBlocks = extractGeneratedFiles(cleaned);
  if (inlineBlocks.length > 0) {
    const cleanFiles = inlineBlocks.slice(0, 24).map((b) => ({
      path: sanitizeFilename(b.filename),
      content: String(b.content ?? "")
    }));
    const entry = cleanFiles.find((f) => /index\.html?$/i.test(f.path))?.path || cleanFiles[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: "Aplicativo gerado no KASH Studio.",
      entryFile: entry,
      files: cleanFiles
    };
  }
  const fencedBlocks = [];
  const usedPaths = /* @__PURE__ */ new Set();
  const codeBlockRegex = /(?:^|\n)(?:([^\n]*?)\r?\n)?```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/g;
  let blockMatch;
  while ((blockMatch = codeBlockRegex.exec(`
${cleaned}`)) !== null) {
    const heading = (blockMatch[1] || "").trim();
    const lang = (blockMatch[2] || "").toLowerCase();
    const body = (blockMatch[3] || "").trim();
    if (!body || lang === "json") continue;
    const headingFileMatch = heading.match(
      /([a-zA-Z0-9_.-]+\.(?:html|htm|css|js|jsx|ts|tsx|json|md|svg|py))/i
    );
    let guessedName = headingFileMatch?.[1] || "";
    if (!guessedName) {
      if (lang === "html" || lang === "htm") guessedName = "index.html";
      else if (lang === "css") guessedName = "styles.css";
      else if (lang === "jsx") guessedName = "App.jsx";
      else if (lang === "tsx") guessedName = "App.tsx";
      else if (lang === "ts" || lang === "typescript") guessedName = "index.ts";
      else if (lang === "js" || lang === "javascript") guessedName = "app.js";
    }
    if (!guessedName) continue;
    let safePath = sanitizeFilename(guessedName);
    if (usedPaths.has(safePath)) {
      const parts = safePath.split(".");
      const ext = parts.length > 1 ? `.${parts.pop()}` : "";
      safePath = `${parts.join(".")}_${usedPaths.size + 1}${ext}`;
    }
    usedPaths.add(safePath);
    fencedBlocks.push({ path: safePath, content: body });
  }
  if (fencedBlocks.length > 0) {
    const entry = fencedBlocks.find((f) => /index\.html?$/i.test(f.path))?.path || fencedBlocks[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: "Aplicativo gerado no KASH Studio.",
      entryFile: entry,
      files: fencedBlocks.slice(0, 24)
    };
  }
  if (/^<!doctype\s+html|^<html[\s>]/i.test(cleaned)) {
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: "Aplicativo gerado no KASH Studio.",
      entryFile: "index.html",
      files: [{ path: "index.html", content: cleaned }]
    };
  }
  const partialFiles = extractPartialJsonFiles(cleaned);
  if (partialFiles.length > 0) {
    const entry = partialFiles.find((f) => /index\.html?$/i.test(f.path))?.path || partialFiles[0].path;
    return {
      projectName: sanitizeProjectName(fallbackProjectName),
      summary: "Aplicativo gerado no KASH Studio.",
      entryFile: entry,
      files: partialFiles
    };
  }
  return null;
}
function readJsonStringLiteralAt(str, startQuoteIdx) {
  if (str[startQuoteIdx] !== '"') return null;
  let i = startQuoteIdx + 1;
  while (i < str.length) {
    const ch = str[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === '"') {
      const rawLiteral = str.slice(startQuoteIdx, i + 1);
      try {
        return { value: String(JSON.parse(rawLiteral)), endIdx: i + 1 };
      } catch {
        const sanitized = rawLiteral.replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
        try {
          return { value: String(JSON.parse(sanitized)), endIdx: i + 1 };
        } catch {
          return {
            value: rawLiteral.slice(1, -1).replace(/\\n/g, "\n").replace(/\\t/g, "	").replace(/\\"/g, '"').replace(/\\\\/g, "\\"),
            endIdx: i + 1
          };
        }
      }
    }
    i++;
  }
  return null;
}
function extractPartialJsonFiles(text2) {
  const filesIdx = text2.search(/"files"\s*:\s*\[/i);
  const startIdx = filesIdx >= 0 ? filesIdx : 0;
  const results = [];
  const seen = /* @__PURE__ */ new Set();
  let currentPath = null;
  let currentContent = null;
  let i = startIdx;
  while (i < text2.length && results.length < 24) {
    if (text2[i] !== '"') {
      i++;
      continue;
    }
    const keyToken = readJsonStringLiteralAt(text2, i);
    if (!keyToken) break;
    i = keyToken.endIdx;
    let j = i;
    while (j < text2.length && /\s/.test(text2[j])) j++;
    if (text2[j] !== ":") continue;
    j++;
    while (j < text2.length && /\s/.test(text2[j])) j++;
    if (text2[j] !== '"') {
      i = j;
      continue;
    }
    const valToken = readJsonStringLiteralAt(text2, j);
    if (!valToken) break;
    i = valToken.endIdx;
    const k = keyToken.value.toLowerCase();
    if (k === "path" || k === "filename" || k === "name") {
      currentPath = valToken.value;
    } else if (k === "content") {
      currentContent = valToken.value;
    }
    if (currentPath && currentContent !== null) {
      const safePath = sanitizeFilename(currentPath);
      if (!seen.has(safePath)) {
        seen.add(safePath);
        results.push({ path: safePath, content: currentContent });
      }
      currentPath = null;
      currentContent = null;
    }
  }
  return results;
}
function detectStreamedPathsFromPartialJson(text2) {
  const paths = [];
  const seen = /* @__PURE__ */ new Set();
  const pathRegex = /"(?:path|filename|name)"\s*:\s*"([^"\n]{1,120})"/gi;
  let m;
  while ((m = pathRegex.exec(text2)) !== null) {
    const clean = sanitizeFilename(m[1]);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      paths.push(clean);
    }
  }
  return paths;
}
function buildThemeStyleGuidance(themeStyle) {
  switch (themeStyle) {
    case "dark":
      return "Paleta visual: Tema Escuro Profissional (#090b10 fundo base, #111622 superf\xEDcies elevadas com borda sutil 1px rgba(255,255,255,0.08), texto #f8fafc, texto secund\xE1rio #94a3b8, cor de destaque \xFAnica e n\xEDtida sem gradientes gen\xE9ricos).";
    case "light":
      return "Paleta visual: Tema Claro Minimalista (#f8fafc fundo base, #ffffff cart\xF5es com borda sutil #e2e8f0, texto #0f172a, texto secund\xE1rio #475569, acento s\xF3brio e elegante com contraste WCAG AA >= 4.5:1).";
    case "corporate":
      return "Paleta visual: SaaS Corporativo Sobriedade & Clareza (superf\xEDcies neutras limpas, tabelas e m\xE9tricas com `font-variant-numeric: tabular-nums`, hierarquia executiva objetiva, zero ru\xEDdo visual).";
    case "editorial":
      return "Paleta visual: Editorial Contempor\xE2neo (tipografia expressiva combinando fonte de exibi\xE7\xE3o refinada com corpo altamente leg\xEDvel, bastante respiro/espa\xE7amento, divisores finos 1px).";
    default:
      return "Paleta visual: Escolha a paleta e contraste mais adequados ao dom\xEDnio do aplicativo (evite gradientes roxos gen\xE9ricos ou visual clich\xEA; priorize sofistica\xE7\xE3o, contraste n\xEDtido e 60% fundo neutro / 30% superf\xEDcie estrutural / 10% cor de a\xE7\xE3o).";
  }
}
platformRouter.post("/studio/ai-edit", async (req, res) => {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const dbUser = req.dbUser;
    const {
      filename,
      content,
      instruction,
      modelId,
      projectName,
      projectFiles,
      scope,
      runtimeError
    } = req.body;
    const effectiveInstruction = (instruction || "").trim() || (runtimeError ? `Corrija o erro de execu\xE7\xE3o: ${runtimeError}` : "");
    if (!effectiveInstruction) {
      return res.status(400).json({ error: "Descreva a altera\xE7\xE3o desejada para o KASH Studio." });
    }
    const studioAccess = await checkUserFeatureAccess(dbUser.id, "studio_ai");
    if (!studioAccess.allowed) {
      return res.status(403).json({
        error: studioAccess.reason || "KASH Studio com IA indispon\xEDvel neste plano.",
        upgradeRequired: true,
        requiredPlan: studioAccess.requiredPlan || "pro"
      });
    }
    const requestedCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
    const modelAccess = await checkModelAccess(dbUser.id, requestedCfg.id);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || "Modelo indispon\xEDvel neste plano.",
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || "pro"
      });
    }
    const quota = await checkUserQuota(dbUser.id, "chat", 0, requestedCfg.id);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || "Cota atingida." });
    }
    const normalizedProjectName = sanitizeProjectName(projectName || "App KASH Studio");
    const validProjectFiles = Array.isArray(projectFiles) ? projectFiles.filter((f) => f && typeof f.filename === "string" && typeof f.content === "string").slice(0, 10) : [];
    if (scope === "project" && validProjectFiles.length > 0) {
      const filesContext = validProjectFiles.map((f) => `--- ${f.filename} ---
${String(f.content).slice(0, 16e3)}`).join("\n\n");
      const multiSystemInstruction = [
        "Voc\xEA \xE9 o arquiteto full-stack e UI designer s\xEAnior do KASH STUDIO.",
        "Sua tarefa \xE9 evoluir ou corrigir m\xFAltiplos arquivos do projeto de forma coordenada e completa.",
        "REGRAS OBRIGAT\xD3RIAS:",
        "1. Preserve todas as funcionalidades que j\xE1 funcionam e s\xF3 altere ou crie os arquivos necess\xE1rios para atender exatamente \xE0 solicita\xE7\xE3o.",
        "2. C\xF3digo 100% completo e execut\xE1vel em cada arquivo retornado (zero TODO, zero retic\xEAncias, zero c\xF3digo omitido).",
        "3. Mantenha classes HTML, seletores CSS, IDs e eventos JS perfeitamente sincronizados entre todos os arquivos.",
        "4. Em JS/JSX: n\xE3o deixe erros de sintaxe, vari\xE1veis indefinidas, imports quebrados ou JSON.parse sem try/catch.",
        '5. Retorne JSON v\xE1lido no formato exato: {"projectName":"Nome","summary":"Resumo claro em portugu\xEAs do que foi corrigido/alterado","entryFile":"index.html","files":[{"path":"...","content":"..."}]}'
      ].join("\n");
      const multiUserPrompt = [
        `Projeto: ${normalizedProjectName}`,
        filename ? `Arquivo em foco no editor: ${filename}` : "",
        runtimeError ? `ERRO DETECTADO NO CONSOLE DA PR\xC9VIA (prioridade m\xE1xima corrigir):
${runtimeError}` : "",
        `Instru\xE7\xE3o:
${effectiveInstruction}`,
        `Arquivos atuais do projeto:
${filesContext}`
      ].filter(Boolean).join("\n\n");
      let rawOut = "";
      let usedModel = requestedCfg.id;
      if (requestedCfg.provider === "gemini") {
        const gemOut = await runGeminiStudioStructuredApp({
          apiModel: requestedCfg.apiModel,
          thinkingLevel: requestedCfg.thinkingLevel,
          systemInstruction: multiSystemInstruction,
          userPrompt: multiUserPrompt,
          signal: controller.signal
        });
        rawOut = gemOut.fullText;
        usedModel = gemOut.modelUsed;
      } else {
        const toolCtx2 = {
          userId: dbUser.id,
          conversationId: 0,
          projectTitle: normalizedProjectName,
          modelId: requestedCfg.id,
          attachments: [],
          collectedSources: /* @__PURE__ */ new Map(),
          collectedImages: [],
          collectedSavedFiles: []
        };
        const univOut = await runUniversalChatWithTools({
          modelCfg: requestedCfg,
          effectiveThinkingLevel: requestedCfg.thinkingLevel,
          systemInstruction: multiSystemInstruction,
          history: [{ role: "user", content: multiUserPrompt, attachments: [] }],
          enableGoogleSearch: false,
          disableTools: true,
          toolCtx: toolCtx2,
          onChunk: () => void 0,
          signal: controller.signal
        });
        rawOut = univOut.fullText;
        usedModel = univOut.providerUsed || requestedCfg.id;
      }
      const parsedMulti = parseGeneratedAppPayload(rawOut, normalizedProjectName);
      if (!parsedMulti || !parsedMulti.files.length) {
        return res.status(502).json({
          error: "N\xE3o foi poss\xEDvel aplicar a edi\xE7\xE3o coordenada no projeto. Tente novamente ou selecione Gemini 4 Flash."
        });
      }
      const hasJsx = parsedMulti.files.some((f) => /\.(jsx|tsx)$/i.test(f.path));
      const inferredStack = hasJsx ? "react" : parsedMulti.files.some((f) => /\.html?$/i.test(f.path)) ? "web" : "node";
      const normalizedOutFiles = normalizeGeneratedStudioFiles(parsedMulti.files, inferredStack);
      const existingRows = await db.select().from(workspaceFiles).where(
        and7(
          eq9(workspaceFiles.userId, dbUser.id),
          eq9(workspaceFiles.projectName, normalizedProjectName)
        )
      );
      const persistedFiles = [];
      for (const entry of normalizedOutFiles) {
        const mimeType = guessStudioMime(entry.path);
        const language = guessStudioLang(entry.path);
        const sizeBytes = Buffer.byteLength(entry.content, "utf8");
        const match = existingRows.find((r) => r.filename === entry.path && !r.isBinary);
        if (match) {
          const [updated] = await db.update(workspaceFiles).set({
            content: entry.content,
            mimeType,
            language,
            sizeBytes,
            updatedAt: /* @__PURE__ */ new Date()
          }).where(and7(eq9(workspaceFiles.id, match.id), eq9(workspaceFiles.userId, dbUser.id))).returning();
          if (updated) persistedFiles.push(updated);
        } else {
          const [inserted] = await db.insert(workspaceFiles).values({
            userId: dbUser.id,
            conversationId: null,
            projectName: normalizedProjectName,
            folderPath: "/studio",
            filename: entry.path,
            mimeType,
            language,
            content: entry.content,
            isBinary: false,
            sizeBytes
          }).returning();
          if (inserted) persistedFiles.push(inserted);
        }
      }
      const targetUpdated = persistedFiles.find((f) => f.filename === (filename || "index.html")) || persistedFiles[0];
      await recordUsageLog({
        userId: dbUser.id,
        actionType: "tool",
        modelId: usedModel,
        inputTokens: estimateTokens(multiSystemInstruction + multiUserPrompt),
        outputTokens: estimateTokens(rawOut),
        detail: `KASH Studio Projeto: ${normalizedProjectName}`
      });
      return res.json({
        updatedContent: targetUpdated?.content || "",
        updatedFiles: persistedFiles,
        summary: parsedMulti.summary,
        modelUsed: usedModel
      });
    }
    const siblingSummary = validProjectFiles.filter((f) => f.filename !== filename).slice(0, 6).map((f) => `--- ${f.filename} ---
${String(f.content).slice(0, 1e4)}`).join("\n\n");
    const systemInstruction = [
      "Voc\xEA \xE9 o engenheiro de software e UI designer s\xEAnior do KASH STUDIO.",
      "Sua tarefa \xE9 transformar, corrigir ou evoluir o arquivo enviado aplicando exatamente o pedido do usu\xE1rio com c\xF3digo completo, limpo, responsivo (mobile 390px e desktop 1440px) e sem TODOs ou placeholders.",
      "Mantenha consist\xEAncia total com as classes CSS, vari\xE1veis `:root`, IDs de DOM e estrutura dos demais arquivos do projeto.",
      'Se o arquivo for HTML/JSX: garanta `<meta name="viewport" content="width=device-width, initial-scale=1.0">`, zero URLs de imagem externas quebradas, SVGs com width/height expl\xEDcitos (18-24px), `tabular-nums` em m\xE9tricas/tabelas e zero overflow horizontal.',
      "Se o arquivo for JS/JSX: trate `JSON.parse` com `try/catch`, evite `import`/`export` quando rodar em navegador puro/UMD e garanta que seletores DOM n\xE3o lancem erro.",
      "IMPORTANTE: Retorne EXCLUSIVAMENTE o conte\xFAdo completo atualizado do arquivo alvo, sem cercas markdown (```), sem explica\xE7\xF5es antes ou depois, pronto para salvar e renderizar diretamente."
    ].join("\n");
    const userPrompt = [
      `Arquivo alvo: ${filename || "index.html"}`,
      projectName ? `Projeto: ${projectName}` : "",
      runtimeError ? `Erro em execu\xE7\xE3o no console da pr\xE9via:
${runtimeError}` : "",
      `Instru\xE7\xE3o de edi\xE7\xE3o:
${effectiveInstruction}`,
      siblingSummary ? `Outros arquivos do projeto (refer\xEAncia):
${siblingSummary}` : "",
      `C\xF3digo / conte\xFAdo atual de ${filename || "index.html"}:
${String(content || "").slice(0, 42e3)}`
    ].filter(Boolean).join("\n\n");
    const toolCtx = {
      userId: dbUser.id,
      conversationId: 0,
      projectTitle: normalizedProjectName,
      modelId: requestedCfg.id,
      attachments: [],
      collectedSources: /* @__PURE__ */ new Map(),
      collectedImages: [],
      collectedSavedFiles: []
    };
    const runEditWithModel = async (cfg) => runUniversalChatWithTools({
      modelCfg: cfg,
      effectiveThinkingLevel: cfg.thinkingLevel,
      systemInstruction,
      history: [{ role: "user", content: userPrompt, attachments: [] }],
      enableGoogleSearch: false,
      disableTools: true,
      toolCtx,
      onChunk: () => void 0,
      signal: controller.signal
    });
    let result;
    try {
      result = await runEditWithModel(requestedCfg);
    } catch (primaryErr) {
      if (requestedCfg.provider !== "gemini" && isProviderConfigured("gemini") && !controller.signal.aborted) {
        console.info(
          `[Studio ai-edit] Fallback autom\xE1tico de ${requestedCfg.id} para Gemini:`,
          primaryErr instanceof Error ? primaryErr.message : String(primaryErr)
        );
        result = await runEditWithModel(resolveUniversalModel("gemini-4-hydrogen"));
      } else {
        throw primaryErr;
      }
    }
    let updatedContent = String(result.fullText || "").trim();
    const fenceMatch = updatedContent.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
    if (fenceMatch) {
      updatedContent = fenceMatch[1];
    }
    if (!updatedContent) {
      return res.status(502).json({
        error: "A IA n\xE3o retornou conte\xFAdo atualizado para o arquivo. Tente novamente."
      });
    }
    await recordUsageLog({
      userId: dbUser.id,
      actionType: "tool",
      modelId: result.providerUsed || requestedCfg.id,
      inputTokens: estimateTokens(systemInstruction + userPrompt),
      outputTokens: estimateTokens(updatedContent),
      detail: `KASH Studio: ${filename || "arquivo"}`
    });
    res.json({
      updatedContent,
      modelUsed: result.providerUsed || requestedCfg.id
    });
  } catch (err) {
    if (controller.signal.aborted) {
      if (!res.headersSent) res.status(499).json({ error: "Edi\xE7\xE3o cancelada." });
      return;
    }
    const formatted = formatGeminiError(err);
    console.error("Erro em /api/studio/ai-edit:", err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});
async function generateStudioProjectWithAI(params) {
  const {
    dbUser,
    prompt,
    projectName,
    stack,
    themeStyle,
    evolutionMode,
    modelId,
    existingFiles,
    onStatus,
    signal
  } = params;
  const requestedCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
  const safeStack = stack && ["web", "react", "pwa", "node"].includes(stack) ? stack : "web";
  const stackInstructions = {
    web: [
      "Gere um Web App completo multi-arquivo com `index.html`, `styles.css` e `app.js`.",
      'Em `index.html`: inclua `<!doctype html>`, `<meta charset="UTF-8" />`, `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, Google Fonts (`Plus Jakarta Sans` e `JetBrains Mono`), `<link rel="stylesheet" href="styles.css" />` no `<head>` e `<script src="app.js" defer></script>` antes de `</body>`.',
      "Em `styles.css`: comece com `*, *::before, *::after { box-sizing: border-box; }` e `html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; }`, defina vari\xE1veis `:root` (`--bg`, `--surface`, `--surface-2`, `--border`, `--text`, `--muted`, `--accent`, `--accent-contrast`), estilize TODAS as classes usadas no HTML e no JS, aplique `font-variant-numeric: tabular-nums` em n\xFAmeros/pre\xE7os/m\xE9tricas, use grids responsivos fluidos e `@media (max-width: 768px)` impec\xE1vel.",
      'Em `app.js`: JavaScript puro do navegador envolvido em `document.addEventListener("DOMContentLoaded", () => { ... })`, SEM `import`/`export`, `JSON.parse` sempre protegido por `try/catch`, persist\xEAncia real em `localStorage` com dados iniciais realistas em portugu\xEAs brasileiro e bot\xE3o funcional para restaurar dados iniciais quando fizer sentido.'
    ].join(" "),
    react: [
      "Gere um aplicativo React 18 completo pronto para rodar direto no navegador com `index.html`, `styles.css` e `App.jsx`.",
      'Em `index.html`: inclua `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`, `<script src="https://cdn.tailwindcss.com"></script>`, Google Fonts (`Plus Jakarta Sans` e `JetBrains Mono`), React 18 UMD (`https://unpkg.com/react@18/umd/react.production.min.js`), ReactDOM 18 UMD (`https://unpkg.com/react-dom@18/umd/react-dom.production.min.js`), Babel Standalone (`https://unpkg.com/@babel/standalone/babel.min.js`), `<link rel="stylesheet" href="styles.css" />`, `<div id="root"></div>` e `<script type="text/babel" data-presets="react,typescript" src="App.jsx"></script>`.',
      'Em `App.jsx`: N\xC3O use `import ... from` nem `export default`. Comece com `const { useState, useEffect, useMemo, useRef, useCallback } = React;`, crie subcomponentes bem organizados + `function App() { ... }` com interatividade completa, dados iniciais ricos em portugu\xEAs, gr\xE1ficos SVG/Canvas quando \xFAtil, persist\xEAncia segura (`try/catch`) em `localStorage`, e finalize com `ReactDOM.createRoot(document.getElementById("root")).render(<App />);`.',
      'Use classes Tailwind consistentes (`max-w-7xl mx-auto px-4 sm:px-6`, `grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4`) e SVGs inline com `width`/`height` expl\xEDcitos (`className="w-5 h-5 shrink-0"`).'
    ].join(" "),
    pwa: [
      "Gere um App Mobile Web / PWA completo com `index.html`, `styles.css`, `app.js` e `manifest.json`.",
      "Layout mobile-first refinado centralizado em telas grandes (`max-width: 480px` com moldura limpa ou navega\xE7\xE3o por abas inferiores fixa com `padding-bottom: 84px`), bot\xF5es e itens clic\xE1veis >= `44px`, tipografia n\xEDtida, vari\xE1veis CSS completas em `styles.css`, JS puro sem `import`/`export` em `app.js` com `localStorage` seguro e `manifest.json` v\xE1lido (incluindo \xEDcone inline `data:image/svg+xml`)."
    ].join(" "),
    node: "Gere um projeto limpo e bem estruturado em TypeScript ou JavaScript (`index.ts` ou `index.js`, `utils.ts` e `README.md`) com l\xF3gica real, tipagem forte, zero depend\xEAncias externas n\xE3o instaladas e exemplos execut\xE1veis direto no Sandbox com `console.log`."
  };
  const validExisting = evolutionMode !== "scratch" && Array.isArray(existingFiles) ? existingFiles.filter((f) => f?.filename && typeof f.content === "string") : [];
  const isEvolution = validExisting.length > 0;
  const existingContext = isEvolution ? `
EVOLU\xC7\xC3O INCREMENTAL DO PROJETO EXISTENTE (preserve funcionalidades que j\xE1 existem e evolua/aprimore conforme o pedido; retorne todos os arquivos completos):
${validExisting.slice(0, 10).map((f) => `--- ${f.filename} ---
${String(f.content).slice(0, 14e3)}`).join("\n\n")}` : "";
  const systemInstruction = [
    "Voc\xEA \xE9 o arquiteto full-stack e UI/UX designer s\xEAnior do KASH STUDIO.",
    "Seu objetivo \xE9 construir aplicativos web com n\xEDvel de produ\xE7\xE3o real: design limpo e aut\xEAntico, intera\xE7\xF5es completas, zero bugs em tempo de execu\xE7\xE3o e responsividade impec\xE1vel.",
    stackInstructions[safeStack],
    buildThemeStyleGuidance(themeStyle),
    "REGRAS OBRIGAT\xD3RIAS DE QUALIDADE E ENGENHARIA:",
    "1. C\xF3digo 100% COMPLETO e execut\xE1vel: zero `TODO`, zero `...c\xF3digo aqui`, zero stubs vazios, zero classes HTML sem estilo CSS correspondente.",
    "2. Acabamento visual humano e moderno: contraste WCAG AA (>= 4.5:1), espa\xE7amento consistente (padding >= 16px, gaps 12px-24px), hierarquia tipogr\xE1fica clara, zero texto cortado/sobreposto, zero excesso de p\xEDlulas/badges decorativas ou bordas grossas coloridas \xE0 esquerda.",
    "3. Responsividade total sem overflow horizontal: use `max-width`, `flex-wrap`, `min-width: 0` e grids fluidos para funcionar perfeitamente de 390px (celular) a 1440px (desktop).",
    "4. M\xEDdia segura: NUNCA use URLs externas quebradas (`unsplash.com`, `picsum.photos`, `via.placeholder.com`). Para gr\xE1ficos, ilustra\xE7\xF5es ou \xEDcones, use SVG inline com `width`/`height` expl\xEDcitos (`18px-24px` para \xEDcones) ou `<canvas>` real.",
    "5. Apps frontend rodam 100% no navegador com estado reativo e `localStorage` seguro \u2014 nunca chame rotas `/api/...` fict\xEDcias.",
    "6. N\xC3O chame ferramentas externas (`create_project`, `generate_document`, etc.): retorne exclusivamente o JSON estruturado do projeto.",
    '7. Formato JSON exato: {"projectName":"Nome Curto","summary":"Resumo claro em portugu\xEAs do que foi constru\xEDdo","entryFile":"index.html","files":[{"path":"index.html","content":"..."},{"path":"styles.css","content":"..."},{"path":"app.js","content":"..."}]}'
  ].join("\n");
  const userPrompt = [
    `Stack escolhida: ${safeStack.toUpperCase()}`,
    projectName?.trim() ? `Nome do projeto: ${projectName.trim()}` : "",
    isEvolution ? "Modo: Evoluir e aprimorar o projeto atual mantendo compatibilidade." : "Modo: Criar novo aplicativo completo do zero.",
    `Especifica\xE7\xE3o do aplicativo:
${prompt.trim()}`,
    existingContext
  ].filter(Boolean).join("\n\n");
  const fallbackName = projectName?.trim() || prompt.trim().slice(0, 42) || "App KASH Studio";
  let lastEmittedFileCount = 0;
  const tryGeminiStructured = async (geminiModelId) => {
    onStatus?.(`Arquitetando aplicativo com ${geminiModelId}...`, 0, []);
    const out = await runGeminiStudioStructuredApp({
      apiModel: geminiModelId,
      thinkingLevel: requestedCfg.thinkingLevel,
      systemInstruction,
      userPrompt,
      onProgress: (chars, accumulated) => {
        const detected = accumulated ? detectStreamedPathsFromPartialJson(accumulated) : [];
        const activeFile = detected[detected.length - 1];
        if (detected.length > lastEmittedFileCount) {
          lastEmittedFileCount = detected.length;
        }
        const label = activeFile ? `Gerando ${activeFile} (${detected.length} arquivo${detected.length > 1 ? "s" : ""} \xB7 ${(chars / 1024).toFixed(1)} KB)...` : `Gerando c\xF3digo e estrutura (${(chars / 1024).toFixed(1)} KB)...`;
        onStatus?.(label, chars, detected);
      },
      signal
    });
    return {
      fullText: out.fullText,
      modelUsed: out.modelUsed,
      parsed: parseGeneratedAppPayload(out.fullText, fallbackName)
    };
  };
  const tryUniversalModel = async (cfg) => {
    onStatus?.(`Construindo aplicativo com ${cfg.label}...`, 0, []);
    const toolCtx = {
      userId: dbUser.id,
      conversationId: 0,
      projectTitle: sanitizeProjectName(projectName || "App KASH Studio"),
      modelId: cfg.id,
      attachments: [],
      collectedSources: /* @__PURE__ */ new Map(),
      collectedImages: [],
      collectedSavedFiles: []
    };
    let accumulated = "";
    let lastNotify = 0;
    const result = await runUniversalChatWithTools({
      modelCfg: cfg,
      effectiveThinkingLevel: cfg.thinkingLevel,
      systemInstruction,
      history: [{ role: "user", content: userPrompt, attachments: [] }],
      enableGoogleSearch: false,
      disableTools: true,
      toolCtx,
      onChunk: (piece) => {
        accumulated += piece;
        const now = Date.now();
        if (now - lastNotify > 550) {
          lastNotify = now;
          const detected = detectStreamedPathsFromPartialJson(accumulated);
          const activeFile = detected[detected.length - 1];
          const label = activeFile ? `Gerando ${activeFile} (${(accumulated.length / 1024).toFixed(1)} KB)...` : `Gerando arquivos (${(accumulated.length / 1024).toFixed(1)} KB)...`;
          onStatus?.(label, accumulated.length, detected);
        }
      },
      signal
    });
    const text2 = result.fullText || "";
    return {
      fullText: text2,
      modelUsed: result.providerUsed || cfg.id,
      parsed: parseGeneratedAppPayload(text2, fallbackName)
    };
  };
  let attemptOut = {
    fullText: "",
    modelUsed: requestedCfg.id,
    parsed: null
  };
  let primaryError = null;
  if (requestedCfg.provider === "gemini") {
    try {
      attemptOut = await tryGeminiStructured(requestedCfg.apiModel);
    } catch (err) {
      primaryError = err;
    }
    if ((!attemptOut.parsed || !attemptOut.parsed.files?.length) && !signal?.aborted) {
      const fallbackModelId = isProviderConfigured("anthropic") ? "anthropic/claude-haiku-5-5" : isProviderConfigured("openai") ? "openai/gpt-4o-mini" : isProviderConfigured("groq") ? "groq/auto" : "";
      if (fallbackModelId) {
        try {
          console.info(
            `[Studio generate-app] Alternando para ${fallbackModelId}:`,
            primaryError instanceof Error ? primaryError.message : String(primaryError)
          );
          attemptOut = await tryUniversalModel(resolveUniversalModel(fallbackModelId));
        } catch (fallbackErr) {
          if (!primaryError) primaryError = fallbackErr;
        }
      }
    }
  } else {
    try {
      attemptOut = await tryUniversalModel(requestedCfg);
    } catch (err) {
      primaryError = err;
    }
    if ((!attemptOut.parsed || !attemptOut.parsed.files?.length) && isProviderConfigured("gemini") && !signal?.aborted) {
      try {
        console.info(
          `[Studio generate-app] Alternando de ${requestedCfg.id} para Gemini:`,
          primaryError instanceof Error ? primaryError.message : "sa\xEDda incompleta"
        );
        attemptOut = await tryGeminiStructured("gemini-4-hydrogen");
      } catch (gemErr) {
        if (!primaryError) primaryError = gemErr;
      }
    }
  }
  const { fullText, modelUsed, parsed } = attemptOut;
  if (!parsed || !parsed.files?.length) {
    if (primaryError) throw primaryError;
    console.warn(
      `[Studio generate-app] Failed to parse output for ${modelUsed} (len=${fullText.length}):`,
      fullText.slice(0, 320)
    );
    throw new Error(
      "A IA n\xE3o retornou a estrutura completa dos arquivos. Tente detalhar um pouco mais ou usar o modelo Gemini."
    );
  }
  onStatus?.(
    "Validando estrutura e salvando arquivos no KASH Studio...",
    fullText.length,
    parsed.files.map((f) => f.path)
  );
  const normalizedFiles = normalizeGeneratedStudioFiles(parsed.files, safeStack);
  const targetProjectName = projectName?.trim() ? sanitizeProjectName(projectName) : parsed.projectName;
  const existingRows = await db.select().from(workspaceFiles).where(
    and7(
      eq9(workspaceFiles.userId, dbUser.id),
      eq9(workspaceFiles.projectName, targetProjectName)
    )
  );
  const savedFiles = [];
  for (const entry of normalizedFiles) {
    const mimeType = guessStudioMime(entry.path);
    const language = guessStudioLang(entry.path);
    const sizeBytes = Buffer.byteLength(entry.content, "utf8");
    const match = existingRows.find((r) => r.filename === entry.path && !r.isBinary);
    if (match) {
      const [updated] = await db.update(workspaceFiles).set({
        content: entry.content,
        mimeType,
        language,
        sizeBytes,
        updatedAt: /* @__PURE__ */ new Date()
      }).where(and7(eq9(workspaceFiles.id, match.id), eq9(workspaceFiles.userId, dbUser.id))).returning();
      savedFiles.push(updated);
    } else {
      const [inserted] = await db.insert(workspaceFiles).values({
        userId: dbUser.id,
        conversationId: null,
        projectName: targetProjectName,
        folderPath: "/studio",
        filename: entry.path,
        mimeType,
        language,
        content: entry.content,
        isBinary: false,
        sizeBytes
      }).returning();
      savedFiles.push(inserted);
    }
  }
  await recordUsageLog({
    userId: dbUser.id,
    actionType: "tool",
    modelId: modelUsed,
    inputTokens: estimateTokens(systemInstruction + userPrompt),
    outputTokens: estimateTokens(fullText),
    detail: `KASH Studio App (${safeStack}): ${targetProjectName}`
  });
  return {
    projectName: targetProjectName,
    entryFile: parsed.entryFile,
    summary: parsed.summary,
    files: savedFiles.filter(Boolean),
    modelUsed
  };
}
platformRouter.post("/studio/generate-app", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { prompt, projectName, stack, themeStyle, evolutionMode, modelId, existingFiles } = req.body;
    if (!prompt?.trim()) {
      return res.status(400).json({ error: "Descreva o aplicativo ou sistema que deseja criar." });
    }
    const [studioAccess, appAccess] = await Promise.all([
      checkUserFeatureAccess(dbUser.id, "studio_ai"),
      checkUserFeatureAccess(dbUser.id, "app_builder")
    ]);
    if (!studioAccess.allowed || !appAccess.allowed) {
      const denied = !studioAccess.allowed ? studioAccess : appAccess;
      return res.status(403).json({
        error: denied.reason || "Cria\xE7\xE3o de aplicativos no KASH Studio indispon\xEDvel neste plano.",
        upgradeRequired: true,
        requiredPlan: denied.requiredPlan || "pro"
      });
    }
    const modelCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
    const modelAccess = await checkModelAccess(dbUser.id, modelCfg.id);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || "Modelo indispon\xEDvel neste plano.",
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || "pro"
      });
    }
    const quota = await checkUserQuota(dbUser.id, "chat", 0, modelCfg.id);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || "Cota atingida." });
    }
    const payload = await generateStudioProjectWithAI({
      dbUser,
      prompt,
      projectName,
      stack,
      themeStyle,
      evolutionMode,
      modelId,
      existingFiles
    });
    res.status(201).json(payload);
  } catch (err) {
    const formatted = formatGeminiError(err);
    console.error("Erro em /api/studio/generate-app:", err);
    res.status(formatted.status).json({ error: formatted.message });
  }
});
platformRouter.post("/studio/generate-app/stream", async (req, res) => {
  const dbUser = req.dbUser;
  const { prompt, projectName, stack, themeStyle, evolutionMode, modelId, existingFiles } = req.body;
  if (!prompt?.trim()) {
    return res.status(400).json({ error: "Descreva o aplicativo ou sistema que deseja criar." });
  }
  const [studioAccess, appAccess] = await Promise.all([
    checkUserFeatureAccess(dbUser.id, "studio_ai"),
    checkUserFeatureAccess(dbUser.id, "app_builder")
  ]);
  if (!studioAccess.allowed || !appAccess.allowed) {
    const denied = !studioAccess.allowed ? studioAccess : appAccess;
    return res.status(403).json({
      error: denied.reason || "Cria\xE7\xE3o de aplicativos no KASH Studio indispon\xEDvel neste plano.",
      upgradeRequired: true,
      requiredPlan: denied.requiredPlan || "pro"
    });
  }
  const modelCfg = resolveUniversalModel(modelId || dbUser.preferences?.defaultModel);
  const modelAccess = await checkModelAccess(dbUser.id, modelCfg.id);
  if (!modelAccess.allowed) {
    return res.status(403).json({
      error: modelAccess.reason || "Modelo indispon\xEDvel neste plano.",
      upgradeRequired: true,
      requiredPlan: modelAccess.requiredPlan || "pro"
    });
  }
  const quota = await checkUserQuota(dbUser.id, "chat", 0, modelCfg.id);
  if (!quota.allowed) {
    return res.status(429).json({ error: quota.reason || "Cota atingida." });
  }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  const sendSse = (event) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}

`);
    }
  };
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  let lastStatusSent = 0;
  let latestStatusMessage = "Iniciando KASH Studio...";
  let latestChars = 0;
  let latestFilesDetected = [];
  const heartbeat = setInterval(() => {
    if (!res.writableEnded) {
      sendSse({
        type: "status",
        message: latestStatusMessage,
        chars: latestChars,
        filesDetected: latestFilesDetected
      });
    }
  }, 3e3);
  try {
    sendSse({ type: "status", message: "Conectando ao motor de cria\xE7\xE3o KASH Studio...", chars: 0, filesDetected: [] });
    const payload = await generateStudioProjectWithAI({
      dbUser,
      prompt,
      projectName,
      stack,
      themeStyle,
      evolutionMode,
      modelId,
      existingFiles,
      signal: controller.signal,
      onStatus: (message, chars, filesDetected) => {
        latestStatusMessage = message;
        if (typeof chars === "number") latestChars = chars;
        if (Array.isArray(filesDetected)) latestFilesDetected = filesDetected;
        const now = Date.now();
        if (now - lastStatusSent >= 400) {
          lastStatusSent = now;
          sendSse({
            type: "status",
            message,
            chars: latestChars,
            filesDetected: latestFilesDetected
          });
        }
      }
    });
    clearInterval(heartbeat);
    if (!controller.signal.aborted && !res.writableEnded) {
      sendSse({ type: "done", ...payload });
    }
    res.end();
  } catch (err) {
    clearInterval(heartbeat);
    if (controller.signal.aborted || res.writableEnded) {
      if (!res.writableEnded) res.end();
      return;
    }
    const formatted = formatGeminiError(err);
    console.error("Erro em /api/studio/generate-app/stream:", err);
    sendSse({ type: "error", error: formatted.message });
    res.end();
  }
});
platformRouter.post("/cloud/upload", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { filename, projectName, folderPath, mimeType, dataBase64, textContent } = req.body;
    if (!filename?.trim()) {
      return res.status(400).json({ error: "Nome do arquivo \xE9 obrigat\xF3rio." });
    }
    const safeName = sanitizeFilename(filename);
    const safeProj = sanitizeProjectName(projectName || "KASH Cloud");
    const safeFolder = sanitizeFolderPath(folderPath);
    let storedContent = "";
    let isBinary = false;
    let sizeBytes = 0;
    if (typeof textContent === "string" && !dataBase64) {
      storedContent = textContent;
      isBinary = false;
      sizeBytes = Buffer.byteLength(textContent, "utf8");
    } else if (typeof dataBase64 === "string" && dataBase64.trim()) {
      const cleanB64 = dataBase64.includes(",") ? dataBase64.split(",")[1] : dataBase64;
      const buf = Buffer.from(cleanB64, "base64");
      sizeBytes = buf.byteLength;
      const isTextMime = (mimeType || "").startsWith("text/") || /\.(txt|md|json|csv|html|css|js|jsx|ts|tsx|py|sql|xml|svg|sh)$/i.test(safeName);
      if (isTextMime) {
        storedContent = buf.toString("utf8");
        isBinary = false;
      } else {
        storedContent = cleanB64;
        isBinary = true;
      }
    } else {
      return res.status(400).json({ error: "Envie o conte\xFAdo do arquivo." });
    }
    if (sizeBytes > 12 * 1024 * 1024) {
      return res.status(400).json({ error: "Tamanho m\xE1ximo por upload individual \xE9 12 MB." });
    }
    const quota = await checkUserQuota(dbUser.id, "storage", sizeBytes);
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || "Espa\xE7o do KASH Cloud excedido." });
    }
    const ext = safeName.split(".").pop()?.toLowerCase() || "text";
    const created = await insertStoredWorkspaceFile({
      userId: dbUser.id,
      conversationId: null,
      projectName: safeProj,
      folderPath: safeFolder,
      filename: safeName,
      mimeType: mimeType || "application/octet-stream",
      language: ext,
      content: storedContent,
      isBinary,
      sizeBytes
    });
    res.status(201).json({ file: created });
  } catch (err) {
    console.error("Erro em /api/cloud/upload:", err);
    res.status(500).json({ error: "Falha ao enviar arquivo para o KASH Cloud." });
  }
});
platformRouter.get("/cloud/backup", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [projRows, fileRows, memRows, agentRows, autoRows] = await Promise.all([
      db.select().from(projects).where(eq9(projects.userId, dbUser.id)),
      db.select().from(workspaceFiles).where(eq9(workspaceFiles.userId, dbUser.id)),
      db.select().from(memories).where(eq9(memories.userId, dbUser.id)),
      db.select().from(agents).where(eq9(agents.userId, dbUser.id)),
      db.select().from(automations).where(eq9(automations.userId, dbUser.id))
    ]);
    const zip = new JSZip2();
    const manifest = {
      version: 1,
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      ownerEmail: dbUser.email,
      projects: projRows,
      memories: memRows,
      agents: agentRows,
      automations: autoRows,
      filesMeta: fileRows.map((f) => ({
        projectName: f.projectName,
        folderPath: f.folderPath,
        filename: f.filename,
        mimeType: f.mimeType,
        language: f.language,
        isBinary: f.isBinary,
        sizeBytes: f.sizeBytes
      }))
    };
    zip.file("kash-backup-manifest.json", JSON.stringify(manifest, null, 2));
    const usedPaths = /* @__PURE__ */ new Set();
    for (const f of fileRows) {
      const projSlug = sanitizeProjectName(f.projectName).replace(/\//g, "_");
      const folderPart = sanitizeFolderPath(f.folderPath).replace(/^\/+/, "");
      let relPath = ["files", projSlug, folderPart, sanitizeFilename(f.filename)].filter(Boolean).join("/");
      if (usedPaths.has(relPath)) {
        relPath = ["files", projSlug, folderPart, `${f.id}_${sanitizeFilename(f.filename)}`].filter(Boolean).join("/");
      }
      usedPaths.add(relPath);
      if (f.isBinary) {
        const buf = await readWorkspaceFileBuffer(f);
        zip.file(relPath, buf);
      } else {
        zip.file(relPath, f.content);
      }
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    const stamp = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="kash-cloud-backup-${stamp}.zip"`);
    res.setHeader("Content-Length", String(buffer.byteLength));
    res.send(buffer);
  } catch (err) {
    console.error("Erro ao gerar backup KASH Cloud:", err);
    res.status(500).json({ error: "Falha ao gerar arquivo ZIP de backup." });
  }
});
platformRouter.post("/cloud/restore", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { zipBase64 } = req.body;
    if (!zipBase64?.trim()) {
      return res.status(400).json({ error: "Selecione um arquivo ZIP de backup KASH Cloud." });
    }
    const cleanB64 = zipBase64.includes(",") ? zipBase64.split(",")[1] : zipBase64;
    const zip = await JSZip2.loadAsync(Buffer.from(cleanB64, "base64"));
    const manifestFile = zip.file("kash-backup-manifest.json");
    let restoredProjects = 0;
    let restoredMemories = 0;
    let restoredFiles = 0;
    if (manifestFile) {
      const manifestRaw = await manifestFile.async("string");
      const manifest = JSON.parse(manifestRaw);
      for (const p of manifest.projects || []) {
        if (!p?.name) continue;
        await db.insert(projects).values({
          userId: dbUser.id,
          name: sanitizeProjectName(p.name),
          description: p.description || "",
          status: p.status || "ativo",
          targetStack: p.targetStack || "Web / Full-Stack",
          instructions: p.instructions || "",
          tasks: Array.isArray(p.tasks) ? p.tasks : []
        });
        restoredProjects += 1;
      }
      for (const m of manifest.memories || []) {
        if (!m?.content) continue;
        await db.insert(memories).values({
          userId: dbUser.id,
          content: m.content.slice(0, 600),
          category: m.category || "geral",
          projectName: m.projectName || "",
          active: true
        });
        restoredMemories += 1;
      }
    }
    const entries = Object.values(zip.files).filter(
      (entry) => !entry.dir && entry.name !== "kash-backup-manifest.json"
    );
    for (const entry of entries.slice(0, 80)) {
      const parts = entry.name.split("/");
      const filename = sanitizeFilename(parts[parts.length - 1] || entry.name);
      const projName = parts[0] === "files" && parts[1] ? sanitizeProjectName(parts[1]) : "Restaurado";
      const folderPath = parts[0] === "files" && parts.length > 3 ? sanitizeFolderPath(parts.slice(2, -1).join("/")) : "/";
      const isText = /\.(txt|md|json|csv|html|css|js|jsx|ts|tsx|py|sql|xml|svg|sh|gradle|kt|java)$/i.test(
        filename
      );
      const buf = await entry.async("nodebuffer");
      const quota = await checkUserQuota(dbUser.id, "storage", buf.byteLength);
      if (!quota.allowed) break;
      await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: null,
        projectName: projName,
        folderPath,
        filename,
        mimeType: isText ? "text/plain;charset=utf-8" : "application/octet-stream",
        language: filename.split(".").pop() || "text",
        content: isText ? buf.toString("utf8") : buf.toString("base64"),
        isBinary: !isText,
        sizeBytes: buf.byteLength
      });
      restoredFiles += 1;
    }
    res.json({
      ok: true,
      restored: { projects: restoredProjects, memories: restoredMemories, files: restoredFiles }
    });
  } catch (err) {
    console.error("Erro ao restaurar backup:", err);
    res.status(500).json({ error: "Arquivo ZIP inv\xE1lido ou corrompido para restaura\xE7\xE3o." });
  }
});
platformRouter.get("/agents", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [agentList, runList] = await Promise.all([
      ensureUserDefaultAgents(dbUser.id),
      db.select().from(agentRuns).where(eq9(agentRuns.userId, dbUser.id)).orderBy(desc6(agentRuns.createdAt)).limit(15)
    ]);
    res.json({ agents: agentList, runs: runList });
  } catch (err) {
    console.error("Erro ao listar agentes:", err);
    res.status(500).json({ error: "Falha ao carregar agentes." });
  }
});
platformRouter.post("/agents", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const agentFeature = await checkUserFeatureAccess(dbUser.id, "agents");
    if (!agentFeature.allowed) {
      return res.status(403).json({
        error: agentFeature.reason || "Agentes inteligentes est\xE3o dispon\xEDveis no plano KASH ULTRA.",
        upgradeRequired: true,
        requiredPlan: agentFeature.requiredPlan || "ultra"
      });
    }
    const quota = await checkUserQuota(dbUser.id, "agent_create");
    if (!quota.allowed) {
      return res.status(429).json({ error: quota.reason || "Limite de agentes atingido." });
    }
    const { name, role, description, systemPrompt, modelId, allowedTools, accentColor } = req.body;
    if (!name?.trim() || !systemPrompt?.trim()) {
      return res.status(400).json({ error: "Informe nome e instru\xE7\xF5es do agente." });
    }
    const safeAgentModelId = resolveUniversalModel(modelId).id;
    const modelAccess = await checkModelAccess(dbUser.id, safeAgentModelId);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || "pro"
      });
    }
    const [created] = await db.insert(agents).values({
      userId: dbUser.id,
      name: name.trim().slice(0, 80),
      role: (role || "Especialista").trim().slice(0, 60),
      description: (description || "").trim().slice(0, 400),
      systemPrompt: systemPrompt.trim().slice(0, 4e3),
      modelId: safeAgentModelId,
      allowedTools: Array.isArray(allowedTools) ? allowedTools.filter((t) => typeof t === "string").slice(0, 12) : [],
      accentColor: ["blue", "emerald", "amber", "violet"].includes(accentColor || "") ? accentColor : "blue"
    }).returning();
    res.status(201).json({ agent: created });
  } catch (err) {
    console.error("Erro ao criar agente:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel criar o agente." });
  }
});
platformRouter.patch("/agents/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(agents).where(and7(eq9(agents.id, id), eq9(agents.userId, dbUser.id))).limit(1);
    if (!existing) return res.status(404).json({ error: "Agente n\xE3o encontrado." });
    const { name, role, description, systemPrompt, modelId, allowedTools, accentColor } = req.body;
    if (modelId) {
      const requestedModelId = resolveUniversalModel(modelId).id;
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || "pro"
        });
      }
    }
    const [updated] = await db.update(agents).set({
      name: name?.trim() ? name.trim().slice(0, 80) : existing.name,
      role: role?.trim() ? role.trim().slice(0, 60) : existing.role,
      description: typeof description === "string" ? description.trim().slice(0, 400) : existing.description,
      systemPrompt: systemPrompt?.trim() ? systemPrompt.trim().slice(0, 4e3) : existing.systemPrompt,
      modelId: modelId ? resolveUniversalModel(modelId).id : existing.modelId,
      allowedTools: Array.isArray(allowedTools) ? allowedTools.filter((t) => typeof t === "string").slice(0, 12) : existing.allowedTools,
      accentColor: ["blue", "emerald", "amber", "violet"].includes(accentColor || "") ? accentColor : existing.accentColor,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and7(eq9(agents.id, id), eq9(agents.userId, dbUser.id))).returning();
    res.json({ agent: updated });
  } catch (err) {
    console.error("Erro ao atualizar agente:", err);
    res.status(500).json({ error: "Falha ao atualizar agente." });
  }
});
platformRouter.delete("/agents/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(agents).where(and7(eq9(agents.id, id), eq9(agents.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Agente n\xE3o encontrado." });
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao excluir agente:", err);
    res.status(500).json({ error: "Falha ao excluir agente." });
  }
});
platformRouter.post("/agents/collaborate", async (req, res) => {
  const dbUser = req.dbUser;
  const { goal, agentIds, projectName } = req.body;
  if (!goal?.trim() || !Array.isArray(agentIds) || agentIds.length === 0) {
    return res.status(400).json({ error: "Informe o objetivo e selecione ao menos 1 agente." });
  }
  const agentAccess = await checkUserFeatureAccess(dbUser.id, "agents");
  if (!agentAccess.allowed) {
    return res.status(403).json({
      error: agentAccess.reason || "Colabora\xE7\xE3o multi-agente requer o plano KASH ULTRA.",
      upgradeRequired: true,
      requiredPlan: agentAccess.requiredPlan || "ultra"
    });
  }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  const sendEv = (payload) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}

`);
    }
  };
  try {
    const result = await runAgentCollaborationPipeline({
      userId: dbUser.id,
      goal: goal.trim().slice(0, 4e3),
      agentIds: agentIds.map(Number).filter((n) => Number.isInteger(n)),
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : void 0,
      onStepStart: (step) => sendEv({ type: "step_start", step }),
      onStepComplete: (step) => sendEv({ type: "step_complete", step }),
      onToolEvent: (event) => sendEv({ type: "tool_event", event }),
      onFileCreated: (file) => sendEv({ type: "file_created", file })
    });
    sendEv({ type: "done", ...result });
    res.end();
  } catch (err) {
    sendEv({
      type: "error",
      error: err instanceof Error ? err.message : "Falha na colabora\xE7\xE3o entre agentes."
    });
    res.end();
  }
});
platformRouter.get("/integrations", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const rows = await db.select({
      id: integrations.id,
      userId: integrations.userId,
      name: integrations.name,
      providerType: integrations.providerType,
      endpointUrl: integrations.endpointUrl,
      httpMethod: integrations.httpMethod,
      headerKeys: integrations.headerKeys,
      description: integrations.description,
      active: integrations.active,
      lastStatus: integrations.lastStatus,
      lastTestedAt: integrations.lastTestedAt,
      createdAt: integrations.createdAt,
      updatedAt: integrations.updatedAt
    }).from(integrations).where(eq9(integrations.userId, dbUser.id)).orderBy(desc6(integrations.updatedAt));
    res.json({ integrations: rows });
  } catch (err) {
    console.error("Erro ao listar integra\xE7\xF5es:", err);
    res.status(500).json({ error: "Falha ao carregar integra\xE7\xF5es KASH Connect." });
  }
});
platformRouter.post("/integrations", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { name, providerType, endpointUrl, httpMethod, headers, description, active } = req.body;
    if (!name?.trim() || !endpointUrl?.trim()) {
      return res.status(400).json({ error: "Informe nome e URL p\xFAblica da integra\xE7\xE3o." });
    }
    const safeUrl = await assertSafePublicUrl(endpointUrl.trim());
    const cleanHeaders = {};
    if (headers && typeof headers === "object") {
      for (const [k, v] of Object.entries(headers)) {
        if (k.trim() && typeof v === "string" && v.trim()) {
          cleanHeaders[k.trim().slice(0, 80)] = v.trim().slice(0, 1200);
        }
      }
    }
    const encrypted = Object.keys(cleanHeaders).length > 0 ? encryptSecretJson(cleanHeaders) : "";
    const method = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(
      (httpMethod || "POST").toUpperCase()
    ) ? (httpMethod || "POST").toUpperCase() : "POST";
    const [created] = await db.insert(integrations).values({
      userId: dbUser.id,
      name: name.trim().slice(0, 80),
      providerType: ["rest_api", "webhook", "rss"].includes(providerType || "") ? providerType : "rest_api",
      endpointUrl: safeUrl.toString(),
      httpMethod: method,
      headersEncrypted: encrypted,
      headerKeys: Object.keys(cleanHeaders),
      description: (description || "").trim().slice(0, 400),
      active: active !== false
    }).returning({
      id: integrations.id,
      userId: integrations.userId,
      name: integrations.name,
      providerType: integrations.providerType,
      endpointUrl: integrations.endpointUrl,
      httpMethod: integrations.httpMethod,
      headerKeys: integrations.headerKeys,
      description: integrations.description,
      active: integrations.active,
      lastStatus: integrations.lastStatus,
      lastTestedAt: integrations.lastTestedAt,
      createdAt: integrations.createdAt,
      updatedAt: integrations.updatedAt
    });
    res.status(201).json({ integration: created });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "N\xE3o foi poss\xEDvel criar a integra\xE7\xE3o."
    });
  }
});
platformRouter.patch("/integrations/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(integrations).where(and7(eq9(integrations.id, id), eq9(integrations.userId, dbUser.id))).limit(1);
    if (!existing) return res.status(404).json({ error: "Integra\xE7\xE3o n\xE3o encontrada." });
    const { name, providerType, endpointUrl, httpMethod, headers, description, active } = req.body;
    const nextUrl = endpointUrl?.trim() ? (await assertSafePublicUrl(endpointUrl.trim())).toString() : existing.endpointUrl;
    let nextEncrypted = existing.headersEncrypted;
    let nextHeaderKeys = existing.headerKeys;
    if (headers && typeof headers === "object") {
      const cleanHeaders = {};
      for (const [k, v] of Object.entries(headers)) {
        if (k.trim() && typeof v === "string" && v.trim()) {
          cleanHeaders[k.trim().slice(0, 80)] = v.trim().slice(0, 1200);
        }
      }
      nextEncrypted = Object.keys(cleanHeaders).length > 0 ? encryptSecretJson(cleanHeaders) : "";
      nextHeaderKeys = Object.keys(cleanHeaders);
    }
    const [updated] = await db.update(integrations).set({
      name: name?.trim() ? name.trim().slice(0, 80) : existing.name,
      providerType: ["rest_api", "webhook", "rss"].includes(providerType || "") ? providerType : existing.providerType,
      endpointUrl: nextUrl,
      httpMethod: httpMethod && ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(httpMethod.toUpperCase()) ? httpMethod.toUpperCase() : existing.httpMethod,
      headersEncrypted: nextEncrypted,
      headerKeys: nextHeaderKeys,
      description: typeof description === "string" ? description.trim().slice(0, 400) : existing.description,
      active: typeof active === "boolean" ? active : existing.active,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and7(eq9(integrations.id, id), eq9(integrations.userId, dbUser.id))).returning({
      id: integrations.id,
      userId: integrations.userId,
      name: integrations.name,
      providerType: integrations.providerType,
      endpointUrl: integrations.endpointUrl,
      httpMethod: integrations.httpMethod,
      headerKeys: integrations.headerKeys,
      description: integrations.description,
      active: integrations.active,
      lastStatus: integrations.lastStatus,
      lastTestedAt: integrations.lastTestedAt,
      createdAt: integrations.createdAt,
      updatedAt: integrations.updatedAt
    });
    res.json({ integration: updated });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Falha ao atualizar integra\xE7\xE3o."
    });
  }
});
platformRouter.delete("/integrations/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(integrations).where(and7(eq9(integrations.id, id), eq9(integrations.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Integra\xE7\xE3o n\xE3o encontrada." });
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao remover integra\xE7\xE3o:", err);
    res.status(500).json({ error: "Falha ao excluir integra\xE7\xE3o." });
  }
});
platformRouter.post("/integrations/:id/test", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const { payload, queryParams } = req.body || {};
    const result = await executeIntegrationRequest({
      integrationId: id,
      userId: dbUser.id,
      payload,
      queryParams
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Falha ao testar integra\xE7\xE3o."
    });
  }
});
platformRouter.get("/automations", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [autoList, runList, notifList] = await Promise.all([
      db.select().from(automations).where(eq9(automations.userId, dbUser.id)).orderBy(desc6(automations.updatedAt)),
      db.select().from(automationRuns).where(eq9(automationRuns.userId, dbUser.id)).orderBy(desc6(automationRuns.createdAt)).limit(30),
      db.select().from(notifications).where(eq9(notifications.userId, dbUser.id)).orderBy(desc6(notifications.createdAt)).limit(40)
    ]);
    res.json({ automations: autoList, runs: runList, notifications: notifList });
  } catch (err) {
    console.error("Erro ao listar automa\xE7\xF5es:", err);
    res.status(500).json({ error: "Falha ao carregar automa\xE7\xF5es e lembretes." });
  }
});
platformRouter.post("/automations", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const quota = await checkUserQuota(dbUser.id, "automation_create");
    if (!quota.allowed) {
      const autoAccess = await checkUserFeatureAccess(dbUser.id, "automations");
      return res.status(autoAccess.allowed ? 429 : 403).json({
        error: quota.reason || "Limite de automa\xE7\xF5es atingido.",
        upgradeRequired: true,
        requiredPlan: autoAccess.allowed ? void 0 : "ultra"
      });
    }
    const {
      name,
      description,
      prompt,
      modelId,
      agentId,
      projectName,
      integrationId,
      scheduleType,
      intervalMinutes,
      status
    } = req.body;
    if (!name?.trim() || !prompt?.trim()) {
      return res.status(400).json({ error: "Informe nome e prompt da automa\xE7\xE3o." });
    }
    const safeAutoModelId = resolveUniversalModel(modelId).id;
    const modelAccess = await checkModelAccess(dbUser.id, safeAutoModelId);
    if (!modelAccess.allowed) {
      return res.status(403).json({
        error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || "pro"
      });
    }
    const safeSchedule = ["interval", "daily", "once", "manual"].includes(scheduleType || "") ? scheduleType : "interval";
    const safeInterval = Math.max(5, Math.min(10080, Number(intervalMinutes || 60)));
    const safeStatus = status === "paused" ? "paused" : "active";
    const [created] = await db.insert(automations).values({
      userId: dbUser.id,
      name: name.trim().slice(0, 90),
      description: (description || "").trim().slice(0, 400),
      prompt: prompt.trim().slice(0, 3e3),
      modelId: safeAutoModelId,
      agentId: typeof agentId === "number" && agentId > 0 ? agentId : null,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : "",
      integrationId: typeof integrationId === "number" && integrationId > 0 ? integrationId : null,
      scheduleType: safeSchedule,
      intervalMinutes: safeInterval,
      nextRunAt: safeStatus === "active" ? computeNextRunAt(safeSchedule, safeInterval) : null,
      status: safeStatus
    }).returning();
    res.status(201).json({ automation: created });
  } catch (err) {
    console.error("Erro ao criar automa\xE7\xE3o:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel criar a automa\xE7\xE3o." });
  }
});
platformRouter.patch("/automations/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(automations).where(and7(eq9(automations.id, id), eq9(automations.userId, dbUser.id))).limit(1);
    if (!existing) return res.status(404).json({ error: "Automa\xE7\xE3o n\xE3o encontrada." });
    const {
      status,
      scheduleType,
      intervalMinutes,
      prompt,
      name,
      description,
      modelId,
      agentId,
      projectName,
      integrationId
    } = req.body;
    let nextModelId = existing.modelId;
    if (modelId) {
      const requestedModelId = resolveUniversalModel(modelId).id;
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || "pro"
        });
      }
      nextModelId = requestedModelId;
    }
    const nextSchedule = ["interval", "daily", "once", "manual"].includes(scheduleType || "") ? scheduleType : existing.scheduleType;
    const nextInterval = typeof intervalMinutes === "number" ? Math.max(5, Math.min(10080, intervalMinutes)) : existing.intervalMinutes;
    const nextStatus = ["active", "paused", "completed"].includes(status || "") ? status : existing.status;
    const [updated] = await db.update(automations).set({
      name: name?.trim() ? name.trim().slice(0, 90) : existing.name,
      description: typeof description === "string" ? description.trim().slice(0, 400) : existing.description,
      prompt: prompt?.trim() ? prompt.trim().slice(0, 3e3) : existing.prompt,
      modelId: nextModelId,
      agentId: agentId === null ? null : typeof agentId === "number" && agentId > 0 ? agentId : existing.agentId,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : existing.projectName,
      integrationId: integrationId === null ? null : typeof integrationId === "number" && integrationId > 0 ? integrationId : existing.integrationId,
      scheduleType: nextSchedule,
      intervalMinutes: nextInterval,
      status: nextStatus,
      nextRunAt: nextStatus === "active" ? computeNextRunAt(nextSchedule, nextInterval) : null,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and7(eq9(automations.id, id), eq9(automations.userId, dbUser.id))).returning();
    res.json({ automation: updated });
  } catch (err) {
    console.error("Erro ao atualizar automa\xE7\xE3o:", err);
    res.status(500).json({ error: "Falha ao atualizar automa\xE7\xE3o." });
  }
});
platformRouter.delete("/automations/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(automations).where(and7(eq9(automations.id, id), eq9(automations.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Automa\xE7\xE3o n\xE3o encontrada." });
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao excluir automa\xE7\xE3o:", err);
    res.status(500).json({ error: "Falha ao excluir automa\xE7\xE3o." });
  }
});
platformRouter.post("/automations/:id/run", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const out = await executeSingleAutomation(id, dbUser.id);
    res.json(out);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : "Falha ao executar automa\xE7\xE3o."
    });
  }
});
platformRouter.get("/notifications", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const list = await db.select().from(notifications).where(eq9(notifications.userId, dbUser.id)).orderBy(desc6(notifications.createdAt)).limit(40);
    res.json({ notifications: list });
  } catch (err) {
    console.error("Erro ao carregar notifica\xE7\xF5es:", err);
    res.status(500).json({ error: "Falha ao carregar lembretes." });
  }
});
platformRouter.post("/notifications/read-all", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await db.update(notifications).set({ isRead: true }).where(eq9(notifications.userId, dbUser.id));
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao marcar notifica\xE7\xF5es:", err);
    res.status(500).json({ error: "Falha ao atualizar lembretes." });
  }
});
platformRouter.patch("/notifications/:id/read", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    await db.update(notifications).set({ isRead: true }).where(and7(eq9(notifications.id, id), eq9(notifications.userId, dbUser.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao marcar notifica\xE7\xE3o:", err);
    res.status(500).json({ error: "Falha ao marcar lembrete." });
  }
});
platformRouter.post("/notifications", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { title, body } = req.body;
    if (!title?.trim()) {
      return res.status(400).json({ error: "Informe um t\xEDtulo para o lembrete." });
    }
    const [created] = await db.insert(notifications).values({
      userId: dbUser.id,
      title: title.trim().slice(0, 120),
      body: (body || "").trim().slice(0, 1e3) || title.trim(),
      kind: "reminder",
      isRead: false,
      linkView: "automation"
    }).returning();
    res.status(201).json({ notification: created });
  } catch (err) {
    console.error("Erro ao criar lembrete:", err);
    res.status(500).json({ error: "Falha ao salvar lembrete." });
  }
});
platformRouter.delete("/notifications/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    await db.delete(notifications).where(and7(eq9(notifications.id, id), eq9(notifications.userId, dbUser.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao excluir lembrete:", err);
    res.status(500).json({ error: "Falha ao excluir lembrete." });
  }
});
platformRouter.delete("/notifications", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await db.delete(notifications).where(and7(eq9(notifications.userId, dbUser.id), eq9(notifications.isRead, true)));
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao limpar lembretes lidos:", err);
    res.status(500).json({ error: "Falha ao limpar lembretes lidos." });
  }
});
platformRouter.get("/marketplace", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const [items, installs] = await Promise.all([
      ensureOfficialMarketplaceItems(),
      db.select({ itemId: marketplaceInstalls.itemId }).from(marketplaceInstalls).where(eq9(marketplaceInstalls.userId, dbUser.id))
    ]);
    res.json({
      items,
      installedIds: installs.map((i) => i.itemId)
    });
  } catch (err) {
    console.error("Erro ao carregar Marketplace:", err);
    res.status(500).json({ error: "Falha ao carregar cat\xE1logo do Marketplace." });
  }
});
platformRouter.post("/marketplace/:id/install", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [item] = await db.select().from(marketplaceItems).where(eq9(marketplaceItems.id, id)).limit(1);
    if (!item) return res.status(404).json({ error: "Item do Marketplace n\xE3o encontrado." });
    const cfg = item.configJson || {};
    let localEntityType = "agent";
    let localEntityId = null;
    if (item.kind === "agent") {
      const agentAccess = await checkUserFeatureAccess(dbUser.id, "agents");
      if (!agentAccess.allowed) {
        return res.status(403).json({
          error: agentAccess.reason,
          upgradeRequired: true,
          requiredPlan: "ultra"
        });
      }
      const quota = await checkUserQuota(dbUser.id, "agent_create");
      if (!quota.allowed) return res.status(429).json({ error: quota.reason });
      const [created] = await db.insert(agents).values({
        userId: dbUser.id,
        name: String(cfg.name || item.title).slice(0, 80),
        role: String(cfg.role || item.category).slice(0, 60),
        description: item.description.slice(0, 400),
        systemPrompt: String(cfg.systemPrompt || item.description).slice(0, 4e3),
        modelId: resolveUniversalModel(String(cfg.modelId || "gemini-4-hydrogen")).id,
        allowedTools: Array.isArray(cfg.allowedTools) ? cfg.allowedTools : [],
        accentColor: String(cfg.accentColor || "violet")
      }).returning();
      localEntityType = "agent";
      localEntityId = created.id;
    } else if (item.kind === "automation") {
      const quota = await checkUserQuota(dbUser.id, "automation_create");
      if (!quota.allowed) {
        const autoAccess = await checkUserFeatureAccess(dbUser.id, "automations");
        return res.status(autoAccess.allowed ? 429 : 403).json({
          error: quota.reason,
          upgradeRequired: true
        });
      }
      const sched = String(cfg.scheduleType || "daily");
      const interval = Number(cfg.intervalMinutes || 1440);
      const [created] = await db.insert(automations).values({
        userId: dbUser.id,
        name: String(cfg.name || item.title).slice(0, 90),
        description: String(cfg.description || item.description).slice(0, 400),
        prompt: String(cfg.prompt || item.description).slice(0, 3e3),
        modelId: resolveUniversalModel(String(cfg.modelId || "gemini-4-hydrogen")).id,
        scheduleType: sched,
        intervalMinutes: interval,
        nextRunAt: computeNextRunAt(sched, interval),
        status: "active"
      }).returning();
      localEntityType = "automation";
      localEntityId = created.id;
    } else if (item.kind === "integration") {
      const endpointUrl = String(cfg.endpointUrl || "").trim();
      const safeUrl = await assertSafePublicUrl(endpointUrl);
      const method = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(
        String(cfg.httpMethod || "GET").toUpperCase()
      ) ? String(cfg.httpMethod || "GET").toUpperCase() : "GET";
      const providerType = ["rest_api", "webhook", "rss"].includes(String(cfg.providerType || "")) ? String(cfg.providerType) : "rest_api";
      const [created] = await db.insert(integrations).values({
        userId: dbUser.id,
        name: String(cfg.name || item.title).slice(0, 80),
        providerType,
        endpointUrl: safeUrl.toString(),
        httpMethod: method,
        headersEncrypted: "",
        headerKeys: [],
        description: String(cfg.description || item.description).slice(0, 400),
        active: true
      }).returning();
      localEntityType = "integration";
      localEntityId = created.id;
    } else {
      const memQuota = await checkUserQuota(dbUser.id, "memory_create");
      if (!memQuota.allowed) {
        return res.status(403).json({
          error: memQuota.reason,
          upgradeRequired: true,
          requiredPlan: "pro"
        });
      }
      const [created] = await db.insert(memories).values({
        userId: dbUser.id,
        content: String(cfg.memoryContent || item.description).slice(0, 600),
        category: String(cfg.category || "preferencia"),
        projectName: String(cfg.projectName || "Marketplace"),
        active: true
      }).returning();
      localEntityType = "memory";
      localEntityId = created.id;
    }
    await db.insert(marketplaceInstalls).values({
      userId: dbUser.id,
      itemId: item.id,
      localEntityType,
      localEntityId
    });
    await db.update(marketplaceItems).set({ installCount: sql3`${marketplaceItems.installCount} + 1` }).where(eq9(marketplaceItems.id, item.id));
    res.status(201).json({
      ok: true,
      installedType: localEntityType,
      localEntityId
    });
  } catch (err) {
    console.error("Erro ao instalar item do Marketplace:", err);
    res.status(500).json({
      error: err instanceof Error ? err.message : "Falha ao instalar item do Marketplace."
    });
  }
});
platformRouter.post("/marketplace/publish", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const {
      kind,
      agentId,
      automationId,
      integrationId,
      title,
      description,
      memoryContent,
      category
    } = req.body;
    const resolvedKind = kind || "agent";
    const safeCategory = (category || "Comunidade").trim().slice(0, 40);
    const authorName = dbUser.displayName || "Criador KASH";
    if (resolvedKind === "agent") {
      if (!Number.isInteger(agentId)) {
        return res.status(400).json({ error: "Selecione um agente v\xE1lido para publicar." });
      }
      const [ag] = await db.select().from(agents).where(and7(eq9(agents.id, agentId), eq9(agents.userId, dbUser.id))).limit(1);
      if (!ag) return res.status(404).json({ error: "Agente n\xE3o encontrado." });
      const slug2 = `community-agent-${dbUser.id}-${ag.id}-${Date.now()}`;
      const [published2] = await db.insert(marketplaceItems).values({
        slug: slug2,
        authorUserId: dbUser.id,
        authorName,
        title: (title?.trim() || ag.name).slice(0, 90),
        description: (description?.trim() || ag.description || `Agente especializado em ${ag.role}`).slice(0, 400),
        kind: "agent",
        category: safeCategory,
        configJson: {
          name: ag.name,
          role: ag.role,
          systemPrompt: ag.systemPrompt,
          modelId: ag.modelId,
          allowedTools: ag.allowedTools,
          accentColor: ag.accentColor
        },
        isOfficial: false,
        published: true
      }).returning();
      return res.status(201).json({ item: published2 });
    }
    if (resolvedKind === "automation") {
      if (!Number.isInteger(automationId)) {
        return res.status(400).json({ error: "Selecione uma automa\xE7\xE3o v\xE1lida para publicar." });
      }
      const [auto] = await db.select().from(automations).where(and7(eq9(automations.id, automationId), eq9(automations.userId, dbUser.id))).limit(1);
      if (!auto) return res.status(404).json({ error: "Automa\xE7\xE3o n\xE3o encontrada." });
      const slug2 = `community-auto-${dbUser.id}-${auto.id}-${Date.now()}`;
      const [published2] = await db.insert(marketplaceItems).values({
        slug: slug2,
        authorUserId: dbUser.id,
        authorName,
        title: (title?.trim() || auto.name).slice(0, 90),
        description: (description?.trim() || auto.description || auto.prompt.slice(0, 180)).slice(0, 400),
        kind: "automation",
        category: safeCategory,
        configJson: {
          name: auto.name,
          description: auto.description,
          prompt: auto.prompt,
          scheduleType: auto.scheduleType,
          intervalMinutes: auto.intervalMinutes,
          modelId: auto.modelId
        },
        isOfficial: false,
        published: true
      }).returning();
      return res.status(201).json({ item: published2 });
    }
    if (resolvedKind === "integration") {
      if (!Number.isInteger(integrationId)) {
        return res.status(400).json({ error: "Selecione uma integra\xE7\xE3o Connect v\xE1lida para publicar." });
      }
      const [integ] = await db.select().from(integrations).where(and7(eq9(integrations.id, integrationId), eq9(integrations.userId, dbUser.id))).limit(1);
      if (!integ) return res.status(404).json({ error: "Integra\xE7\xE3o n\xE3o encontrada." });
      const slug2 = `community-connect-${dbUser.id}-${integ.id}-${Date.now()}`;
      const [published2] = await db.insert(marketplaceItems).values({
        slug: slug2,
        authorUserId: dbUser.id,
        authorName,
        title: (title?.trim() || integ.name).slice(0, 90),
        description: (description?.trim() || integ.description || `Conector ${integ.httpMethod} (${integ.providerType})`).slice(0, 400),
        kind: "integration",
        category: safeCategory,
        configJson: {
          name: integ.name,
          providerType: integ.providerType,
          endpointUrl: integ.endpointUrl,
          httpMethod: integ.httpMethod,
          description: integ.description
        },
        isOfficial: false,
        published: true
      }).returning();
      return res.status(201).json({ item: published2 });
    }
    if (!title?.trim() || !memoryContent?.trim()) {
      return res.status(400).json({ error: "Informe t\xEDtulo e instru\xE7\xF5es do Pacote de Prompt." });
    }
    const slug = `community-pack-${dbUser.id}-${Date.now()}`;
    const [published] = await db.insert(marketplaceItems).values({
      slug,
      authorUserId: dbUser.id,
      authorName,
      title: title.trim().slice(0, 90),
      description: (description?.trim() || memoryContent.trim()).slice(0, 400),
      kind: "prompt_pack",
      category: safeCategory,
      configJson: {
        memoryContent: memoryContent.trim().slice(0, 600),
        category: "preferencia",
        projectName: safeCategory
      },
      isOfficial: false,
      published: true
    }).returning();
    res.status(201).json({ item: published });
  } catch (err) {
    console.error("Erro ao publicar no Marketplace:", err);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel publicar no Marketplace." });
  }
});
platformRouter.delete("/marketplace/:id", async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [deleted] = await db.delete(marketplaceItems).where(
      and7(
        eq9(marketplaceItems.id, id),
        eq9(marketplaceItems.authorUserId, dbUser.id),
        eq9(marketplaceItems.isOfficial, false)
      )
    ).returning();
    if (!deleted) {
      return res.status(404).json({ error: "Item n\xE3o encontrado ou sem permiss\xE3o para remover." });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao remover item do Marketplace:", err);
    res.status(500).json({ error: "Falha ao remover publica\xE7\xE3o do Marketplace." });
  }
});

// server.ts
var app = express();
var PORT = Number(process.env.PORT || 3e3);
app.set("trust proxy", 1);
app.post(
  "/api/webhooks/stripe",
  express.raw({ type: "application/json", limit: "2mb" }),
  async (req, res) => {
    const sigHeader = req.headers["stripe-signature"];
    const signature = typeof sigHeader === "string" ? sigHeader : Array.isArray(sigHeader) ? sigHeader[0] : "";
    if (!signature || !Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: "Cabe\xE7alho stripe-signature ou payload bruto ausente." });
    }
    try {
      const result = await handleStripeWebhookEvent({
        rawBody: req.body,
        signature
      });
      return res.status(200).json(result);
    } catch (err) {
      const errObj = err;
      const msg = errObj?.message || "Erro ao processar webhook Stripe.";
      const isSigErr = errObj?.type === "StripeSignatureVerificationError" || msg.toLowerCase().includes("signature") || msg.includes("No signatures");
      console.error("[Stripe Webhook Error]", msg);
      return res.status(isSigErr ? 400 : 500).json({ error: msg });
    }
  }
);
app.use(express.json({ limit: "30mb" }));
function guessMimeType(filename) {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    txt: "text/plain",
    md: "text/markdown",
    html: "text/html",
    css: "text/css",
    js: "application/javascript",
    jsx: "text/javascript",
    ts: "application/typescript",
    tsx: "text/typescript",
    py: "text/x-python",
    json: "application/json",
    csv: "text/csv",
    xml: "application/xml",
    svg: "image/svg+xml",
    sql: "application/sql",
    sh: "application/x-sh"
  };
  return map[ext] || "text/plain";
}
function guessLanguage(filename, fallback = "text") {
  const ext = filename.split(".").pop()?.toLowerCase() || "";
  const map = {
    html: "html",
    css: "css",
    js: "javascript",
    jsx: "jsx",
    ts: "typescript",
    tsx: "tsx",
    py: "python",
    json: "json",
    md: "markdown",
    sql: "sql",
    sh: "bash",
    txt: "text"
  };
  return map[ext] || fallback;
}
app.options("/api/health", (_req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.status(204).end();
});
app.get("/api/health", (_req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, service: "kash-ia" });
});
app.get("/api/share-link", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const host = (req.get("host") || "").trim();
  const proto = (req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
  const isDevHost = host.startsWith("ais-dev-");
  const isLocalHost = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  const currentOrigin = host ? `${proto}://${host}` : "https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app";
  let publicOrigin = currentOrigin;
  if (isDevHost) {
    publicOrigin = `${proto}://${host.replace(/^ais-dev-/, "ais-pre-")}`;
  } else if (isLocalHost) {
    publicOrigin = "https://ais-pre-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app";
  }
  let isPublicLive = !isDevHost && !isLocalHost;
  if (isDevHost || isLocalHost) {
    try {
      const probe = await fetch(`${publicOrigin}/api/health`, {
        method: "GET",
        signal: AbortSignal.timeout(2e3)
      });
      isPublicLive = probe.ok;
    } catch {
      isPublicLive = false;
    }
  }
  const activeOrigin = isPublicLive ? publicOrigin : currentOrigin;
  res.json({
    appUrl: activeOrigin,
    installUrl: `${activeOrigin}/?install=1`,
    publicInstallUrl: `${publicOrigin}/?install=1`,
    isPublicLive,
    isDevHost
  });
});
app.get("/api/launcher.html", async (req, res) => {
  const host = (req.get("host") || "").trim();
  const proto = (req.get("x-forwarded-proto") || req.protocol || "https").split(",")[0].trim();
  let safeQueryOrigin = null;
  if (typeof req.query.origin === "string") {
    try {
      const parsed = new URL(req.query.origin);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        safeQueryOrigin = parsed.origin;
      }
    } catch {
      safeQueryOrigin = null;
    }
  }
  const hostOrigin = host && !host.startsWith("localhost") && !host.startsWith("127.0.0.1") ? `${proto}://${host}` : null;
  const sharedUrl = "https://ais-pre-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app";
  const devUrl = "https://ais-dev-spasfcv2onn3esnbp7cm6r-769308476744.us-west2.run.app";
  let isSharedLive = Boolean(hostOrigin && !hostOrigin.includes("ais-dev-"));
  if (!isSharedLive) {
    try {
      const probe = await fetch(`${sharedUrl}/api/health`, {
        method: "GET",
        signal: AbortSignal.timeout(1800)
      });
      isSharedLive = probe.ok;
    } catch {
      isSharedLive = false;
    }
  }
  const candidates = Array.from(
    new Set(
      [
        hostOrigin && !hostOrigin.includes("ais-dev-") ? hostOrigin : null,
        isSharedLive ? sharedUrl : null,
        safeQueryOrigin && !safeQueryOrigin.includes("localhost") && !safeQueryOrigin.includes("127.0.0.1") ? safeQueryOrigin : null,
        hostOrigin,
        devUrl,
        sharedUrl
      ].filter((v) => Boolean(v))
    )
  );
  const rawChatId = typeof req.query.chat === "string" ? Number(req.query.chat) : NaN;
  const safeChatId = Number.isInteger(rawChatId) && rawChatId > 0 ? rawChatId : null;
  const targetSuffix = safeChatId ? `/?chat=${safeChatId}` : "/?install=1";
  const serializedSuffix = JSON.stringify(targetSuffix).replace(/</g, "\\u003c");
  const serializedCandidates = JSON.stringify(candidates).replace(/</g, "\\u003c");
  const html = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
    <title>KASH IA</title>
    <meta name="theme-color" content="#06070a" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="KASH IA" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        height: 100%;
        background: #06070a;
        color: #f1f5f9;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .shell {
        min-height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 24px 24px 72px;
        text-align: center;
        background: radial-gradient(ellipse at top, rgba(59,130,246,0.12), transparent 55%), #06070a;
      }
      .badge {
        width: 68px;
        height: 68px;
        border-radius: 20px;
        background: linear-gradient(135deg, #2563eb, #7c3aed);
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        font-size: 24px;
        letter-spacing: -0.04em;
        color: #fff;
        box-shadow: 0 20px 45px -12px rgba(37, 99, 235, 0.5);
        margin-bottom: 18px;
      }
      h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
      p { font-size: 13px; color: #94a3b8; margin-top: 8px; max-width: 320px; line-height: 1.5; }
      .spinner {
        width: 22px;
        height: 22px;
        border: 2.5px solid rgba(255,255,255,0.14);
        border-top-color: #ffffff;
        border-radius: 50%;
        animation: spin 0.75s linear infinite;
        margin-top: 22px;
      }
      .actions {
        display: none;
        flex-direction: column;
        gap: 10px;
        width: 100%;
        max-width: 280px;
        margin-top: 18px;
      }
      .btn {
        width: 100%;
        padding: 12px 18px;
        border-radius: 14px;
        border: 0;
        background: #ffffff;
        color: #06070a;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .btn-secondary {
        background: rgba(255,255,255,0.08);
        color: #e2e8f0;
        border: 1px solid rgba(255,255,255,0.12);
      }
      .credit {
        position: fixed;
        bottom: max(18px, env(safe-area-inset-bottom));
        font-size: 11px;
        color: #64748b;
        line-height: 1.5;
      }
      .credit strong { color: #cbd5e1; font-weight: 600; display: block; }
      @keyframes spin { to { transform: rotate(360deg); } }
    </style>
  </head>
  <body>
    <main class="shell">
      <div class="badge">K</div>
      <h1>KASH IA</h1>
      <p id="statusText">Abrindo KASH IA...</p>
      <div id="spinner" class="spinner"></div>
      <div id="actions" class="actions">
        <a id="externalBtn" class="btn" href="#" target="_blank" rel="noopener noreferrer">Abrir KASH IA</a>
        <button id="retryBtn" class="btn btn-secondary" type="button">Tentar novamente</button>
      </div>
      <div class="credit">
        <strong>Melquis Souza</strong>
        <span>IG: @melquiskk</span>
      </div>
    </main>
    <script>
      var CANDIDATES = ${serializedCandidates};
      var TARGET_SUFFIX = ${serializedSuffix};
      var statusEl = document.getElementById('statusText');
      var spinnerEl = document.getElementById('spinner');
      var actionsEl = document.getElementById('actions');
      var retryBtn = document.getElementById('retryBtn');
      var externalBtn = document.getElementById('externalBtn');
      var activeTarget = CANDIDATES[0];
      externalBtn.href = activeTarget + TARGET_SUFFIX;

      function showFallback(msg) {
        statusEl.textContent = msg;
        spinnerEl.style.display = 'none';
        actionsEl.style.display = 'flex';
        externalBtn.href = activeTarget + TARGET_SUFFIX;
      }

      async function probeUrl(url) {
        try {
          var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          var timer = controller ? setTimeout(function () { controller.abort(); }, 6000) : null;
          var res = await fetch(url + '/api/health', {
            method: 'GET',
            mode: 'cors',
            cache: 'no-store',
            signal: controller ? controller.signal : undefined
          });
          if (timer) clearTimeout(timer);
          return res.ok;
        } catch (_err) {
          return false;
        }
      }

      async function findOnlineCandidate() {
        for (var i = 0; i < CANDIDATES.length; i++) {
          var ok = await probeUrl(CANDIDATES[i]);
          if (ok) return CANDIDATES[i];
        }
        return null;
      }

      async function launchOnline() {
        if (!navigator.onLine) {
          showFallback('Sem conex\xE3o com a internet. Conecte-se para abrir o KASH IA.');
          return;
        }
        statusEl.textContent = 'Conectando ao KASH IA...';
        spinnerEl.style.display = 'block';
        actionsEl.style.display = 'none';

        var chosen = await findOnlineCandidate();
        if (!chosen) {
          statusEl.textContent = 'Acordando servidor do KASH IA...';
          await new Promise(function (r) { setTimeout(r, 1200); });
          chosen = await findOnlineCandidate();
        }

        if (!chosen) {
          activeTarget = CANDIDATES[0];
          showFallback('Toque abaixo para abrir o KASH IA no navegador.');
          return;
        }

        activeTarget = chosen;
        externalBtn.href = chosen + TARGET_SUFFIX;
        statusEl.textContent = 'Abrindo KASH IA...';
        window.location.replace(chosen + TARGET_SUFFIX);

        setTimeout(function () {
          showFallback('Toque abaixo para abrir o KASH IA.');
        }, 6500);
      }

      retryBtn.addEventListener('click', function () { launchOnline(); });
      window.addEventListener('online', function () { launchOnline(); });
      setTimeout(function () { launchOnline(); }, 100);
    </script>
  </body>
</html>`;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${safeChatId ? `Kash-IA-Chat-${safeChatId}.html` : "Kash-IA.html"}"`
  );
  res.setHeader("Cache-Control", "no-store");
  res.send(html);
});
var authAttempts = /* @__PURE__ */ new Map();
function checkAuthRateLimit(ip) {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1e3 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}
function formatPublicUser(dbUser) {
  return {
    id: dbUser.id,
    uid: dbUser.uid,
    email: dbUser.email,
    displayName: dbUser.displayName,
    avatarUrl: dbUser.avatarUrl,
    hasPassword: Boolean(dbUser.passwordHash),
    preferences: { ...DEFAULT_USER_PREFERENCES, ...dbUser.preferences },
    createdAt: dbUser.createdAt
  };
}
var SESSION_COOKIE_NAME = "kash_session";
function isSecureRequest(req) {
  return req.secure || (req.get("x-forwarded-proto") || "").includes("https");
}
function setSessionCookie(req, res, token) {
  const maxAge = 30 * 24 * 60 * 60;
  const attrs = isSecureRequest(req) ? "HttpOnly; Secure; SameSite=None; Partitioned" : "HttpOnly; SameSite=Lax";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; ${attrs}`
  );
}
function clearSessionCookie(req, res) {
  const attrs = isSecureRequest(req) ? "HttpOnly; Secure; SameSite=None; Partitioned" : "HttpOnly; SameSite=Lax";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; ${attrs}`
  );
}
function readSessionCookie(req) {
  const rawCookie = req.headers.cookie;
  if (!rawCookie) return null;
  const parts = rawCookie.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}
app.post("/api/auth/register", async (req, res) => {
  const clientIp = req.ip || "unknown";
  if (!checkAuthRateLimit(clientIp)) {
    return res.status(429).json({
      error: "Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente."
    });
  }
  try {
    const { email, password, displayName } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const rawPassword = typeof password === "string" ? password : "";
    const rawName = typeof displayName === "string" ? displayName.trim() : "";
    if (!normalizedEmail || normalizedEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ error: "Informe um endere\xE7o de e-mail v\xE1lido." });
    }
    if (rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: "A senha deve ter entre 6 e 128 caracteres." });
    }
    const existing = await db.select({ id: users.id }).from(users).where(eq10(users.email, normalizedEmail)).limit(1);
    if (existing.length > 0) {
      return res.status(409).json({
        error: "Este e-mail j\xE1 est\xE1 cadastrado. Fa\xE7a login ou entre com Google."
      });
    }
    const finalName = (rawName || normalizedEmail.split("@")[0] || "Usu\xE1rio").slice(0, 80);
    const uid = `local_${crypto4.randomUUID()}`;
    const passwordHash = hashPassword(rawPassword);
    const [created] = await db.insert(users).values({
      uid,
      email: normalizedEmail,
      passwordHash,
      displayName: finalName,
      avatarUrl: "",
      preferences: DEFAULT_USER_PREFERENCES
    }).returning();
    const token = signSessionToken({
      uid: created.uid,
      email: created.email,
      displayName: created.displayName
    });
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: formatPublicUser(created)
    });
  } catch (error) {
    console.error("Erro ao cadastrar conta:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel criar a conta agora." });
  }
});
app.post("/api/auth/login", async (req, res) => {
  const clientIp = req.ip || "unknown";
  if (!checkAuthRateLimit(clientIp)) {
    return res.status(429).json({
      error: "Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente."
    });
  }
  try {
    const { email, password } = req.body;
    const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
    const rawPassword = typeof password === "string" ? password : "";
    if (!normalizedEmail || !rawPassword) {
      return res.status(400).json({ error: "Informe e-mail e senha." });
    }
    const [user] = await db.select().from(users).where(eq10(users.email, normalizedEmail)).limit(1);
    if (!user || !user.passwordHash || !verifyPassword(rawPassword, user.passwordHash)) {
      return res.status(401).json({ error: "E-mail ou senha inv\xE1lidos." });
    }
    const token = signSessionToken({
      uid: user.uid,
      email: user.email,
      displayName: user.displayName
    });
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: formatPublicUser(user)
    });
  } catch (error) {
    console.error("Erro ao fazer login:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel autenticar agora." });
  }
});
app.get("/api/auth/session", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const cookieToken = readSessionCookie(req);
  if (!cookieToken) {
    return res.json({ authenticated: false });
  }
  const payload = verifySessionToken(cookieToken);
  if (!payload) {
    clearSessionCookie(req, res);
    return res.json({ authenticated: false });
  }
  try {
    const dbUser = await getUserByUid(payload.uid);
    if (!dbUser) {
      clearSessionCookie(req, res);
      return res.json({ authenticated: false });
    }
    const refreshedToken = signSessionToken({
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName
    });
    setSessionCookie(req, res, refreshedToken);
    return res.json({
      authenticated: true,
      token: refreshedToken,
      user: formatPublicUser(dbUser)
    });
  } catch (error) {
    console.error("Erro ao restaurar sess\xE3o:", error);
    return res.json({ authenticated: false });
  }
});
app.post("/api/auth/logout", (req, res) => {
  const origin = req.get("origin");
  const expectedHost = (req.get("x-forwarded-host") || req.get("host") || "").split(",")[0].trim();
  const hasCustomHeader = req.get("x-requested-with") === "KashApp";
  let originMatches = false;
  if (origin && expectedHost) {
    try {
      originMatches = new URL(origin).host === expectedHost;
    } catch {
      originMatches = false;
    }
  }
  if (!hasCustomHeader && !originMatches) {
    return res.status(403).json({ error: "Origem n\xE3o autorizada." });
  }
  clearSessionCookie(req, res);
  return res.json({ ok: true });
});
app.post("/api/auth/verify-lock", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { password, firebaseFreshToken } = req.body;
    if (dbUser.passwordHash) {
      if (!password || !verifyPassword(password, dbUser.passwordHash)) {
        return res.status(401).json({ error: "Senha incorreta. Tente novamente." });
      }
      return res.json({ verified: true });
    }
    if (firebaseFreshToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(firebaseFreshToken, true);
        if (decoded.uid === dbUser.uid) {
          return res.json({ verified: true });
        }
      } catch {
        return res.status(401).json({ error: "N\xE3o foi poss\xEDvel confirmar sua conta Google." });
      }
    }
    return res.status(400).json({
      error: "Informe sua senha ou conclua a verifica\xE7\xE3o da conta para desbloquear."
    });
  } catch (error) {
    console.error("Erro ao verificar desbloqueio:", error);
    return res.status(500).json({ error: "Falha ao validar autentica\xE7\xE3o." });
  }
});
app.get("/api/models", requireAuth, async (req, res) => {
  try {
    const plan = await getOrCreateUserPlan(req.dbUser.id);
    res.json({
      models: getModelsWithAvailability(plan.allowedFeatures),
      planId: plan.id
    });
  } catch (error) {
    console.error("Erro ao listar modelos:", error);
    res.status(500).json({ error: "Falha ao carregar modelos dispon\xEDveis." });
  }
});
app.get("/api/me", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const plan = await getOrCreateUserPlan(dbUser.id);
    const publicUser = formatPublicUser(dbUser);
    publicUser.preferences = {
      ...publicUser.preferences,
      defaultModel: resolveUniversalModelForFeatures(
        publicUser.preferences.defaultModel,
        plan.allowedFeatures
      ).id
    };
    res.json({
      user: publicUser
    });
  } catch (error) {
    console.error("Erro ao buscar perfil:", error);
    res.status(500).json({ error: "Erro ao carregar perfil do usu\xE1rio." });
  }
});
app.patch("/api/me", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { displayName, avatarUrl, preferences } = req.body;
    const plan = await getOrCreateUserPlan(dbUser.id);
    if (preferences && typeof preferences === "object" && typeof preferences.defaultModel === "string" && preferences.defaultModel.trim()) {
      const requestedModelId = resolveSafeModel(preferences.defaultModel);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModelId);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || "pro"
        });
      }
    }
    const nextDisplayName = typeof displayName === "string" && displayName.trim() ? displayName.trim().slice(0, 80) : dbUser.displayName;
    let nextAvatarUrl = dbUser.avatarUrl;
    if (typeof avatarUrl === "string") {
      const trimmed = avatarUrl.trim();
      if (trimmed === "" || trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("data:image/")) {
        nextAvatarUrl = trimmed.slice(0, 15e5);
      }
    }
    const mergedPrefs = {
      ...DEFAULT_USER_PREFERENCES,
      ...dbUser.preferences,
      ...preferences && typeof preferences === "object" ? {
        responseTone: ["equilibrado", "conciso", "detalhado", "tecnico"].includes(
          String(preferences.responseTone)
        ) ? preferences.responseTone : dbUser.preferences.responseTone,
        responseLanguage: typeof preferences.responseLanguage === "string" ? preferences.responseLanguage.slice(0, 20) : dbUser.preferences.responseLanguage,
        defaultModel: resolveUniversalModelForFeatures(
          preferences.defaultModel || dbUser.preferences.defaultModel,
          plan.allowedFeatures
        ).id,
        accentColor: preferences.accentColor === "violet" || preferences.accentColor === "electric" ? preferences.accentColor : dbUser.preferences.accentColor,
        voiceName: ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"].includes(
          String(preferences.voiceName)
        ) ? preferences.voiceName : dbUser.preferences.voiceName,
        autoReadResponses: typeof preferences.autoReadResponses === "boolean" ? preferences.autoReadResponses : dbUser.preferences.autoReadResponses,
        speechRate: typeof preferences.speechRate === "number" && preferences.speechRate >= 0.6 && preferences.speechRate <= 1.8 ? preferences.speechRate : dbUser.preferences.speechRate,
        memoryEnabled: typeof preferences.memoryEnabled === "boolean" ? preferences.memoryEnabled : dbUser.preferences.memoryEnabled,
        customInstructions: typeof preferences.customInstructions === "string" ? preferences.customInstructions.slice(0, 1500) : dbUser.preferences.customInstructions
      } : {}
    };
    const [updated] = await db.update(users).set({
      displayName: nextDisplayName,
      avatarUrl: nextAvatarUrl,
      preferences: mergedPrefs,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(eq10(users.id, dbUser.id)).returning();
    invalidateUserCache(dbUser.uid);
    res.json({ user: formatPublicUser(updated) });
  } catch (error) {
    console.error("Erro ao atualizar perfil:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel salvar suas configura\xE7\xF5es." });
  }
});
app.get("/api/conversations", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const list = await db.select().from(conversations).where(eq10(conversations.userId, dbUser.id)).orderBy(desc7(conversations.pinned), desc7(conversations.updatedAt));
    res.json({ conversations: list });
  } catch (error) {
    console.error("Erro ao listar conversas:", error);
    res.status(500).json({ error: "Falha ao carregar hist\xF3rico de conversas." });
  }
});
app.post("/api/conversations", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { title, activeTool, model, projectName } = req.body;
    const plan = await getOrCreateUserPlan(dbUser.id);
    if (typeof model === "string" && model.trim()) {
      const requestedModel = resolveSafeModel(model);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModel);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || "pro"
        });
      }
    }
    const safeConvModel = resolveUniversalModelForFeatures(
      model || dbUser.preferences?.defaultModel,
      plan.allowedFeatures
    ).id;
    const [created] = await db.insert(conversations).values({
      userId: dbUser.id,
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 120) : "Nova conversa",
      activeTool: typeof activeTool === "string" ? activeTool : "chat",
      model: safeConvModel,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : ""
    }).returning();
    res.status(201).json({ conversation: created });
  } catch (error) {
    console.error("Erro ao criar conversa:", error);
    res.status(500).json({ error: "Falha ao criar nova conversa." });
  }
});
app.patch("/api/conversations/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const { title, pinned, archived, locked, projectName, activeTool, model } = req.body;
    if (typeof model === "string" && model.trim()) {
      const requestedModel = resolveSafeModel(model);
      const modelAccess = await checkModelAccess(dbUser.id, requestedModel);
      if (!modelAccess.allowed) {
        return res.status(403).json({
          error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: modelAccess.requiredPlan || "pro"
        });
      }
    }
    const [existing] = await db.select().from(conversations).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: "Conversa n\xE3o encontrada." });
    const [updated] = await db.update(conversations).set({
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 120) : existing.title,
      pinned: typeof pinned === "boolean" ? pinned : existing.pinned,
      archived: typeof archived === "boolean" ? archived : existing.archived,
      locked: typeof locked === "boolean" ? locked : existing.locked,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : existing.projectName,
      activeTool: typeof activeTool === "string" ? activeTool : existing.activeTool,
      model: model ? resolveSafeModel(model) : existing.model,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id))).returning();
    res.json({ conversation: updated });
  } catch (error) {
    console.error("Erro ao atualizar conversa:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel atualizar a conversa." });
  }
});
app.post("/api/conversations/:id/share", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(conversations).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: "Conversa n\xE3o encontrada." });
    if (existing.locked) {
      return res.status(400).json({
        error: "Desbloqueie a conversa antes de gerar um link compartilh\xE1vel."
      });
    }
    const token = existing.shareToken || crypto4.randomBytes(12).toString("base64url");
    const [updated] = existing.shareToken ? [existing] : await db.update(conversations).set({ shareToken: token }).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id))).returning();
    res.json({
      conversation: updated,
      shareToken: token,
      sharePath: `/?share=${encodeURIComponent(token)}`
    });
  } catch (error) {
    console.error("Erro ao gerar link compartilh\xE1vel:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel compartilhar esta conversa." });
  }
});
app.get("/api/shared/:token", async (req, res) => {
  try {
    const token = String(req.params.token || "").trim();
    if (!token || token.length < 8 || token.length > 64) {
      return res.status(404).json({ error: "Conversa compartilhada n\xE3o encontrada." });
    }
    const [conv] = await db.select().from(conversations).where(eq10(conversations.shareToken, token)).limit(1);
    if (!conv || conv.locked) {
      return res.status(404).json({ error: "Conversa n\xE3o encontrada ou protegida." });
    }
    const list = await db.select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      sources: messages.sources,
      generatedImages: messages.generatedImages,
      createdAt: messages.createdAt
    }).from(messages).where(eq10(messages.conversationId, conv.id)).orderBy(asc2(messages.createdAt), asc2(messages.id));
    res.json({
      conversation: {
        title: conv.title,
        model: conv.model,
        createdAt: conv.createdAt
      },
      messages: list
    });
  } catch (error) {
    console.error("Erro ao carregar conversa compartilhada:", error);
    res.status(500).json({ error: "Erro ao carregar conversa compartilhada." });
  }
});
function sendBufferWithRange(req, res, buffer, mimeType, filename, options) {
  const safeName = path2.basename(filename || "arquivo").replace(/[\r\n"]/g, "");
  const lowerMime = (mimeType || "application/octet-stream").toLowerCase();
  const unsafeInline = options?.forceAttachment || lowerMime.includes("svg") || lowerMime.includes("html") || lowerMime.includes("javascript");
  const disp = unsafeInline ? "attachment" : "inline";
  res.setHeader("Content-Type", mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `${disp}; filename="${safeName}"`);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (options?.cacheImmutable) {
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
  } else {
    res.setHeader("Cache-Control", "private, max-age=3600");
  }
  const total = buffer.byteLength;
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === "string" && rangeHeader.startsWith("bytes=") && total > 0) {
    const [startRaw, endRaw] = rangeHeader.replace(/^bytes=/, "").split("-");
    let start = startRaw ? Number.parseInt(startRaw, 10) : 0;
    let end = endRaw ? Number.parseInt(endRaw, 10) : total - 1;
    if (Number.isNaN(start) && !Number.isNaN(end)) {
      start = Math.max(0, total - end);
      end = total - 1;
    }
    if (Number.isNaN(end) || end >= total) {
      end = total - 1;
    }
    if (Number.isNaN(start) || start < 0 || start > end) {
      res.setHeader("Content-Range", `bytes */${total}`);
      return res.status(416).end();
    }
    const chunk = buffer.subarray(start, end + 1);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    res.setHeader("Content-Length", String(chunk.byteLength));
    return res.status(206).send(chunk);
  }
  res.setHeader("Content-Length", String(total));
  return res.status(200).send(buffer);
}
app.get("/api/media/:token", async (req, res) => {
  try {
    const token = String(req.params.token || "").trim();
    const asset = await getMediaAssetByToken(token);
    if (!asset) {
      return res.status(404).json({ error: "M\xEDdia n\xE3o encontrada." });
    }
    const buffer = Buffer.from(asset.dataBase64, "base64");
    const forceAttachment = req.query.download === "1" || req.query.download === "true";
    return sendBufferWithRange(req, res, buffer, asset.mimeType, asset.filename, {
      forceAttachment,
      cacheImmutable: true
    });
  } catch (error) {
    console.error("Erro ao servir m\xEDdia:", error);
    res.status(500).json({ error: "Falha ao carregar m\xEDdia." });
  }
});
app.get("/api/storage/summary", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const plan = await getOrCreateUserPlan(dbUser.id);
    const summary = await getUserStorageSummary(dbUser.id, plan.storageLimitMb);
    res.json(summary);
  } catch (error) {
    console.error("Erro ao calcular resumo de armazenamento:", error);
    res.status(500).json({ error: "Falha ao calcular armazenamento." });
  }
});
app.post("/api/storage/compact", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const result = await compactUserLegacyStorage(dbUser.id);
    const plan = await getOrCreateUserPlan(dbUser.id);
    const summary = await getUserStorageSummary(dbUser.id, plan.storageLimitMb);
    res.json({ ok: true, ...result, summary });
  } catch (error) {
    console.error("Erro ao otimizar armazenamento:", error);
    res.status(500).json({ error: "Falha ao otimizar armazenamento." });
  }
});
app.delete("/api/storage/assets/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId)) {
      return res.status(400).json({ error: "ID inv\xE1lido." });
    }
    const deleted = await deleteMediaAssetForUser(dbUser.id, assetId);
    if (!deleted) {
      return res.status(404).json({ error: "M\xEDdia n\xE3o encontrada." });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao excluir m\xEDdia:", error);
    res.status(500).json({ error: "Falha ao excluir m\xEDdia." });
  }
});
app.get("/api/conversations/:id/attachments", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [conv] = await db.select().from(conversations).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id)));
    if (!conv) return res.status(404).json({ error: "Conversa n\xE3o encontrada." });
    const [convMessages, convFiles] = await Promise.all([
      db.select({
        id: messages.id,
        role: messages.role,
        attachments: messages.attachments,
        generatedImages: messages.generatedImages,
        createdAt: messages.createdAt
      }).from(messages).where(and8(eq10(messages.conversationId, id), eq10(messages.userId, dbUser.id))).orderBy(desc7(messages.createdAt), desc7(messages.id)),
      db.select({
        id: workspaceFiles.id,
        userId: workspaceFiles.userId,
        conversationId: workspaceFiles.conversationId,
        projectName: workspaceFiles.projectName,
        folderPath: workspaceFiles.folderPath,
        filename: workspaceFiles.filename,
        mimeType: workspaceFiles.mimeType,
        language: workspaceFiles.language,
        content: sql4`CASE WHEN ${workspaceFiles.isBinary} OR ${workspaceFiles.mediaAssetId} IS NOT NULL OR ${workspaceFiles.sizeBytes} > 65536 THEN '' ELSE ${workspaceFiles.content} END`,
        isBinary: workspaceFiles.isBinary,
        sizeBytes: workspaceFiles.sizeBytes,
        mediaAssetId: workspaceFiles.mediaAssetId,
        mediaUrl: workspaceFiles.mediaUrl,
        createdAt: workspaceFiles.createdAt,
        updatedAt: workspaceFiles.updatedAt
      }).from(workspaceFiles).where(and8(eq10(workspaceFiles.conversationId, id), eq10(workspaceFiles.userId, dbUser.id))).orderBy(desc7(workspaceFiles.updatedAt))
    ]);
    const messageAttachments = convMessages.flatMap(
      (m) => (m.attachments || []).map((att) => ({
        ...att,
        messageId: m.id,
        createdAt: m.createdAt
      }))
    );
    const generatedImages = convMessages.flatMap(
      (m) => (m.generatedImages || []).map((dataUrl, idx) => ({
        id: `gen_${m.id}_${idx}`,
        messageId: m.id,
        dataUrl,
        createdAt: m.createdAt
      }))
    );
    res.json({ messageAttachments, generatedImages, workspaceFiles: convFiles });
  } catch (error) {
    console.error("Erro ao listar arquivos da conversa:", error);
    res.status(500).json({ error: "Falha ao carregar arquivos desta conversa." });
  }
});
app.get("/api/images/gallery", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const rows = await db.select({
      messageId: messages.id,
      conversationId: messages.conversationId,
      conversationTitle: conversations.title,
      generatedImages: messages.generatedImages,
      attachments: messages.attachments,
      createdAt: messages.createdAt
    }).from(messages).innerJoin(conversations, eq10(messages.conversationId, conversations.id)).where(eq10(messages.userId, dbUser.id)).orderBy(desc7(messages.createdAt), desc7(messages.id)).limit(120);
    const items = [];
    for (const row of rows) {
      for (let i = 0; i < (row.generatedImages || []).length; i++) {
        items.push({
          id: `g_${row.messageId}_${i}`,
          conversationId: row.conversationId,
          conversationTitle: row.conversationTitle,
          dataUrl: row.generatedImages[i],
          name: `Imagem gerada \xB7 ${row.conversationTitle}`,
          kind: "generated",
          createdAt: row.createdAt
        });
      }
      for (const att of row.attachments || []) {
        if (att.mimeType?.startsWith("image/") && (att.mediaUrl || att.dataBase64)) {
          items.push({
            id: `u_${row.messageId}_${att.id}`,
            conversationId: row.conversationId,
            conversationTitle: row.conversationTitle,
            dataUrl: att.mediaUrl || `data:${att.mimeType};base64,${att.dataBase64}`,
            name: att.name,
            kind: "uploaded",
            createdAt: row.createdAt
          });
        }
      }
    }
    res.json({ images: items });
  } catch (error) {
    console.error("Erro ao carregar galeria de imagens:", error);
    res.status(500).json({ error: "Falha ao carregar imagens." });
  }
});
app.delete("/api/conversations/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(conversations).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Conversa n\xE3o encontrada." });
    await db.delete(mediaAssets).where(
      and8(
        eq10(mediaAssets.userId, dbUser.id),
        eq10(mediaAssets.conversationId, id),
        sql4`NOT EXISTS (SELECT 1 FROM workspace_files wf WHERE wf.media_asset_id = ${mediaAssets.id})`
      )
    ).catch(() => void 0);
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao excluir conversa:", error);
    res.status(500).json({ error: "Erro ao excluir conversa." });
  }
});
app.delete("/api/conversations", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await db.delete(conversations).where(eq10(conversations.userId, dbUser.id));
    await db.delete(mediaAssets).where(
      and8(
        eq10(mediaAssets.userId, dbUser.id),
        sql4`NOT EXISTS (SELECT 1 FROM workspace_files wf WHERE wf.media_asset_id = ${mediaAssets.id})`
      )
    ).catch(() => void 0);
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao limpar conversas:", error);
    res.status(500).json({ error: "Erro ao limpar todas as conversas." });
  }
});
app.get("/api/conversations/:id/messages", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [conv] = await db.select().from(conversations).where(and8(eq10(conversations.id, id), eq10(conversations.userId, dbUser.id)));
    if (!conv) return res.status(404).json({ error: "Conversa n\xE3o encontrada." });
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(100, rawLimit) : 40;
    const rawBefore = Number(req.query.beforeId);
    const beforeId = Number.isInteger(rawBefore) && rawBefore > 0 ? rawBefore : null;
    const whereCond = beforeId ? and8(
      eq10(messages.conversationId, id),
      eq10(messages.userId, dbUser.id),
      lt2(messages.id, beforeId)
    ) : and8(eq10(messages.conversationId, id), eq10(messages.userId, dbUser.id));
    const [descRows, countRows] = await Promise.all([
      db.select().from(messages).where(whereCond).orderBy(desc7(messages.id)).limit(limit + 1),
      db.select({ cnt: sql4`count(*)::int` }).from(messages).where(and8(eq10(messages.conversationId, id), eq10(messages.userId, dbUser.id)))
    ]);
    const hasMore = descRows.length > limit;
    const pageRows = hasMore ? descRows.slice(0, limit) : descRows;
    const ordered = pageRows.reverse();
    const nextBeforeId = hasMore && ordered.length > 0 ? ordered[0].id : null;
    res.json({
      conversation: conv,
      messages: ordered,
      hasMore,
      nextBeforeId,
      totalCount: countRows[0]?.cnt || ordered.length
    });
  } catch (error) {
    console.error("Erro ao buscar mensagens:", error);
    res.status(500).json({ error: "Falha ao carregar mensagens." });
  }
});
var activeChatRequests = /* @__PURE__ */ new Map();
var activeConvRequestKey = /* @__PURE__ */ new Map();
function mergeContinuationText(existing, continuation) {
  const prev = existing || "";
  const next = continuation || "";
  if (!prev) return next;
  if (!next) return prev;
  const maxOverlap = Math.min(80, prev.length, next.length);
  for (let len = maxOverlap; len >= 12; len--) {
    const tail = prev.slice(-len);
    if (next.startsWith(tail)) {
      return prev + next.slice(len);
    }
  }
  const needsSpace = /[A-Za-zÀ-ÿ0-9,;:\)]$/.test(prev) && /^[A-Za-zÀ-ÿ0-9\(]/.test(next);
  return needsSpace ? `${prev} ${next}` : `${prev}${next}`;
}
app.post("/api/chat/cancel", requireAuth, (req, res) => {
  const dbUser = req.dbUser;
  const body = req.body || {};
  const targetReqId = typeof body.requestId === "string" && body.requestId.trim() || (typeof body.conversationId === "number" ? activeConvRequestKey.get(`${dbUser.id}:${body.conversationId}`) : void 0);
  if (!targetReqId) {
    return res.json({ ok: true, cancelled: false });
  }
  const entry = activeChatRequests.get(targetReqId);
  if (!entry || entry.userId !== dbUser.id) {
    return res.json({ ok: true, cancelled: false });
  }
  entry.interruptedByUser = true;
  if (!entry.controller.signal.aborted) {
    const abortErr = new Error("Gera\xE7\xE3o interrompida pelo usu\xE1rio.");
    abortErr.name = "AbortError";
    entry.controller.abort(abortErr);
  }
  return res.json({ ok: true, cancelled: true, requestId: entry.requestId });
});
app.post("/api/chat/stream", requireAuth, async (req, res) => {
  const dbUser = req.dbUser;
  const body = req.body;
  const requestId = typeof body.requestId === "string" && body.requestId.trim().slice(0, 64) || typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"].trim().slice(0, 64) || `req_${Date.now()}_${crypto4.randomUUID().slice(0, 8)}`;
  const rawMessage = typeof body.message === "string" ? body.message.trim() : "";
  const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 6) : [];
  const tool = body.tool || "chat";
  const userPlanForChat = await getOrCreateUserPlan(dbUser.id);
  const modelCfg = typeof body.model === "string" && body.model.trim() ? resolveUniversalModel(body.model) : resolveUniversalModelForFeatures(
    dbUser.preferences?.defaultModel,
    userPlanForChat.allowedFeatures
  );
  const model = modelCfg.id;
  if (!rawMessage && attachments.length === 0 && !body.regenerateFromMessageId && !body.continueFromMessageId) {
    return res.status(400).json({ error: "Envie uma mensagem ou anexo." });
  }
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("X-Request-Id", requestId);
  res.socket?.setNoDelay?.(true);
  res.flushHeaders?.();
  let clientClosed = false;
  const activeAttemptController = new AbortController();
  const reqEntry = {
    requestId,
    userId: dbUser.id,
    conversationId: body.conversationId,
    controller: activeAttemptController,
    interruptedByUser: false,
    startedAt: Date.now()
  };
  const convKey = body.conversationId ? `${dbUser.id}:${body.conversationId}` : null;
  if (convKey) {
    const prevReqId = activeConvRequestKey.get(convKey);
    if (prevReqId && prevReqId !== requestId) {
      const prevEntry = activeChatRequests.get(prevReqId);
      if (prevEntry && !prevEntry.controller.signal.aborted) {
        prevEntry.interruptedByUser = true;
        const supersededErr = new Error("Nova solicita\xE7\xE3o iniciada nesta conversa.");
        supersededErr.name = "AbortError";
        prevEntry.controller.abort(supersededErr);
      }
    }
    activeConvRequestKey.set(convKey, requestId);
  }
  activeChatRequests.set(requestId, reqEntry);
  const onConnectionClosed = () => {
    if (!res.writableEnded) {
      clientClosed = true;
      if (!activeAttemptController.signal.aborted) {
        const closeErr = new Error("Conex\xE3o encerrada pelo cliente.");
        closeErr.name = "AbortError";
        activeAttemptController.abort(closeErr);
      }
    }
  };
  res.on("close", onConnectionClosed);
  req.on("aborted", onConnectionClosed);
  const sendEvent = (payload) => {
    if (!res.writableEnded && !clientClosed) {
      res.write(`data: ${JSON.stringify(payload)}

`);
    }
  };
  sendEvent({ type: "request", requestId });
  try {
    const modelAccess = await checkModelAccess(dbUser.id, model);
    if (!modelAccess.allowed) {
      sendEvent({
        type: "error",
        error: modelAccess.reason || "Este modelo requer um plano superior em KASH Premium.",
        upgradeRequired: true,
        requiredPlan: modelAccess.requiredPlan || "pro"
      });
      return res.end();
    }
    const reqToolFeature = getToolRequiredFeature(tool);
    if (reqToolFeature) {
      const toolAccess = await checkUserFeatureAccess(dbUser.id, reqToolFeature);
      if (!toolAccess.allowed) {
        sendEvent({
          type: "error",
          error: toolAccess.reason || "Esta ferramenta requer um plano superior em KASH Premium.",
          upgradeRequired: true,
          requiredPlan: toolAccess.requiredPlan || "pro"
        });
        return res.end();
      }
    }
    const quota = await checkUserQuota(
      dbUser.id,
      tool === "image_generation" ? "image" : tool === "video_generation" ? "video" : "chat",
      0,
      model
    );
    if (!quota.allowed) {
      sendEvent({
        type: "error",
        error: quota.reason || "Cota de utiliza\xE7\xE3o atingida.",
        upgradeRequired: true
      });
      return res.end();
    }
    const userPrefs = { ...DEFAULT_USER_PREFERENCES, ...dbUser.preferences };
    const isEditingOrRegenerating = Boolean(
      body.editMessageId || body.regenerateFromMessageId || body.continueFromMessageId
    );
    let conversationId = body.conversationId;
    let convRecord;
    let priorHistory = [];
    let activeMemories = [];
    let continueTarget;
    const memoriesQuery = userPrefs.memoryEnabled ? db.select().from(memories).where(and8(eq10(memories.userId, dbUser.id), eq10(memories.active, true))).orderBy(desc7(memories.updatedAt)).limit(20) : Promise.resolve([]);
    if (conversationId && !isEditingOrRegenerating) {
      const [foundConv, fetchedHistory, fetchedMemories] = await Promise.all([
        db.select().from(conversations).where(and8(eq10(conversations.id, conversationId), eq10(conversations.userId, dbUser.id))).then(([row]) => row),
        db.select().from(messages).where(
          and8(
            eq10(messages.conversationId, conversationId),
            eq10(messages.userId, dbUser.id)
          )
        ).orderBy(desc7(messages.id)).limit(RECENT_HISTORY_WINDOW),
        memoriesQuery
      ]);
      convRecord = foundConv;
      priorHistory = foundConv ? fetchedHistory.reverse() : [];
      activeMemories = fetchedMemories;
    } else if (conversationId) {
      const [foundConv, fetchedMemories] = await Promise.all([
        db.select().from(conversations).where(and8(eq10(conversations.id, conversationId), eq10(conversations.userId, dbUser.id))).then(([row]) => row),
        memoriesQuery
      ]);
      convRecord = foundConv;
      activeMemories = fetchedMemories;
    } else {
      const autoTitle = rawMessage ? rawMessage.slice(0, 54) + (rawMessage.length > 54 ? "..." : "") : attachments[0]?.name || "Nova conversa";
      const [[created], fetchedMemories] = await Promise.all([
        db.insert(conversations).values({
          userId: dbUser.id,
          title: autoTitle,
          activeTool: tool,
          model
        }).returning(),
        memoriesQuery
      ]);
      convRecord = created;
      conversationId = created.id;
      activeMemories = fetchedMemories;
      sendEvent({ type: "conversation", conversation: created });
    }
    if (!convRecord) {
      const autoTitle = rawMessage ? rawMessage.slice(0, 54) + (rawMessage.length > 54 ? "..." : "") : attachments[0]?.name || "Nova conversa";
      const [created] = await db.insert(conversations).values({
        userId: dbUser.id,
        title: autoTitle,
        activeTool: tool,
        model
      }).returning();
      convRecord = created;
      conversationId = created.id;
      priorHistory = [];
      sendEvent({ type: "conversation", conversation: created });
    }
    let activeUserMsg;
    if (body.editMessageId) {
      const [targetMsg] = await db.select().from(messages).where(
        and8(
          eq10(messages.id, body.editMessageId),
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          eq10(messages.role, "user")
        )
      );
      if (!targetMsg) {
        sendEvent({ type: "error", error: "Mensagem para edi\xE7\xE3o n\xE3o encontrada." });
        return res.end();
      }
      await db.delete(messages).where(
        and8(
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          gte2(messages.id, targetMsg.id)
        )
      );
      priorHistory = (await db.select().from(messages).where(
        and8(
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id)
        )
      ).orderBy(desc7(messages.id)).limit(24)).reverse();
    } else if (body.regenerateFromMessageId) {
      const [assistantTarget] = await db.select().from(messages).where(
        and8(
          eq10(messages.id, body.regenerateFromMessageId),
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          eq10(messages.role, "assistant")
        )
      );
      if (!assistantTarget) {
        sendEvent({ type: "error", error: "Resposta para regenerar n\xE3o encontrada." });
        return res.end();
      }
      await db.delete(messages).where(
        and8(
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          gte2(messages.id, assistantTarget.id)
        )
      );
      priorHistory = (await db.select().from(messages).where(
        and8(
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id)
        )
      ).orderBy(desc7(messages.id)).limit(RECENT_HISTORY_WINDOW)).reverse();
      activeUserMsg = priorHistory[priorHistory.length - 1];
    } else if (body.continueFromMessageId) {
      const [assistantTarget] = await db.select().from(messages).where(
        and8(
          eq10(messages.id, body.continueFromMessageId),
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          eq10(messages.role, "assistant")
        )
      );
      if (!assistantTarget) {
        sendEvent({ type: "error", error: "Mensagem para continuar n\xE3o encontrada." });
        return res.end();
      }
      continueTarget = assistantTarget;
      priorHistory = (await db.select().from(messages).where(
        and8(
          eq10(messages.conversationId, convRecord.id),
          eq10(messages.userId, dbUser.id),
          lt2(messages.id, assistantTarget.id)
        )
      ).orderBy(desc7(messages.id)).limit(RECENT_HISTORY_WINDOW)).reverse();
      activeUserMsg = [...priorHistory].reverse().find((m) => m.role === "user");
    }
    let userInsertPromise = Promise.resolve(
      activeUserMsg
    );
    if (!body.regenerateFromMessageId && !continueTarget) {
      userInsertPromise = (async () => {
        const persistedAttachments = attachments.length ? await offloadAttachments({
          userId: dbUser.id,
          conversationId: convRecord.id,
          attachments
        }) : [];
        const [insertedUser] = await db.insert(messages).values({
          conversationId: convRecord.id,
          userId: dbUser.id,
          role: "user",
          content: rawMessage,
          toolUsed: tool,
          attachments: persistedAttachments,
          sources: [],
          generatedImages: []
        }).returning();
        activeUserMsg = insertedUser;
        if (!res.writableEnded) {
          sendEvent({ type: "user_message", message: insertedUser });
        }
        return insertedUser;
      })();
      if (convRecord.title === "Nova conversa" && priorHistory.length === 0 && rawMessage) {
        const nextTitle = rawMessage.slice(0, 56) + (rawMessage.length > 56 ? "..." : "");
        void db.update(conversations).set({ title: nextTitle, updatedAt: /* @__PURE__ */ new Date() }).where(eq10(conversations.id, convRecord.id)).returning().then(([renamed]) => {
          if (renamed && !res.writableEnded) {
            sendEvent({ type: "conversation", conversation: renamed });
          }
        }).catch(() => {
        });
      }
    }
    let activeProjectInstructions = "";
    if (convRecord.projectName) {
      const [matchedProject] = await db.select({ instructions: projects.instructions }).from(projects).where(and8(eq10(projects.userId, dbUser.id), eq10(projects.name, convRecord.projectName))).limit(1);
      if (matchedProject?.instructions) {
        activeProjectInstructions = matchedProject.instructions;
      }
    }
    const scopedMemories = activeMemories.filter(
      (m) => !m.projectName || convRecord?.projectName && m.projectName.toLowerCase() === convRecord.projectName.toLowerCase()
    );
    let conversationSummary = convRecord.contextSummary || "";
    if (priorHistory.length >= RECENT_HISTORY_WINDOW && priorHistory[0]?.id) {
      conversationSummary = await ensureConversationContextSummary({
        conversationId: convRecord.id,
        userId: dbUser.id,
        currentSummary: conversationSummary,
        summarizedUpToMessageId: convRecord.summarizedUpToMessageId || 0,
        oldestRecentMessageId: priorHistory[0].id,
        signal: activeAttemptController.signal
      }).catch(() => conversationSummary);
    }
    const systemInstruction = buildSystemInstruction({
      tool,
      preferences: userPrefs,
      memories: scopedMemories.map((m) => ({
        content: m.content,
        category: m.category,
        projectName: m.projectName
      })),
      userName: dbUser.displayName,
      projectName: convRecord.projectName || void 0,
      projectInstructions: activeProjectInstructions || void 0,
      conversationSummary: conversationSummary || void 0
    });
    if (tool === "image_generation") {
      const promptText = (body.regenerateFromMessageId ? activeUserMsg?.content : rawMessage) || rawMessage || "Crie uma imagem art\xEDstica futurista.";
      const rawAtts = body.regenerateFromMessageId ? activeUserMsg?.attachments || attachments : attachments;
      try {
        checkToolRateLimit(dbUser.id, "image");
        sendEvent({
          type: "tool_event",
          event: {
            toolName: "generate_image",
            label: "Gera\xE7\xE3o / Edi\xE7\xE3o de Imagem",
            status: "running"
          }
        });
        await userInsertPromise;
        const activeAtts = await hydrateAttachmentsForModel(rawAtts);
        const imgRes = await generateUniversalImage({
          prompt: promptText,
          style: body.imageOptions?.style || "padrao",
          aspectRatio: body.imageOptions?.aspectRatio || "1:1",
          quality: body.imageOptions?.quality || "padrao",
          model: body.imageOptions?.model || "auto",
          useUploadedImage: activeAtts.some((a) => a.mimeType.startsWith("image/")),
          attachments: activeAtts
        });
        const storedImageUrls = await offloadGeneratedImages({
          userId: dbUser.id,
          conversationId: convRecord.id,
          images: imgRes.images
        });
        const assistantText = imgRes.caption || `Imagem gerada com sucesso para: "${promptText}" (${body.imageOptions?.aspectRatio || "1:1"} \xB7 ${imgRes.modelUsed}).`;
        sendEvent({
          type: "tool_event",
          event: {
            toolName: "generate_image",
            label: "Gera\xE7\xE3o / Edi\xE7\xE3o de Imagem",
            status: "completed",
            detail: `${storedImageUrls.length} imagem(ns)`
          }
        });
        sendEvent({ type: "chunk", text: assistantText });
        if (storedImageUrls.length) {
          sendEvent({ type: "images", images: storedImageUrls });
        }
        const [savedAssistant2] = await db.insert(messages).values({
          conversationId: convRecord.id,
          userId: dbUser.id,
          role: "assistant",
          content: assistantText,
          toolUsed: tool,
          attachments: [],
          sources: [],
          generatedImages: storedImageUrls
        }).returning();
        await db.update(conversations).set({ updatedAt: /* @__PURE__ */ new Date(), activeTool: tool, model }).where(eq10(conversations.id, convRecord.id));
        await recordUsageLog({
          userId: dbUser.id,
          actionType: "image",
          modelId: imgRes.modelUsed || "gemini-3.1-flash-lite-image",
          inputTokens: estimateTokens(promptText),
          outputTokens: 320,
          detail: `Imagem no chat (${body.imageOptions?.aspectRatio || "1:1"})`
        }).catch(() => void 0);
        sendEvent({
          type: "done",
          assistantMessage: savedAssistant2,
          savedFiles: [],
          newMemories: []
        });
        return res.end();
      } catch (imgErr) {
        await userInsertPromise.catch(() => void 0);
        const formatted = formatGeminiError(imgErr);
        const safeMsg = formatted.status === 429 || formatted.status === 503 || formatted.status === 403 ? "A gera\xE7\xE3o de imagens est\xE1 temporariamente indispon\xEDvel no momento. Tente novamente em instantes." : formatted.message;
        sendEvent({ type: "error", error: safeMsg });
        return res.end();
      }
    }
    if (tool === "video_generation") {
      const promptText = (body.regenerateFromMessageId ? activeUserMsg?.content : rawMessage) || rawMessage || "Cena cinematogr\xE1fica futurista em movimento suave";
      const rawAtts = body.regenerateFromMessageId ? activeUserMsg?.attachments || attachments : attachments;
      try {
        checkToolRateLimit(dbUser.id, "image");
        sendEvent({
          type: "tool_event",
          event: {
            toolName: "generate_video",
            label: body.videoOptions?.model === "capcut-studio" ? "CapCut Studio \xB7 Edi\xE7\xE3o de V\xEDdeo" : "V\xEDdeos IA & CapCut Studio",
            status: "running",
            detail: `${body.videoOptions?.aspectRatio || "16:9"} \xB7 ${body.videoOptions?.durationSeconds || 3}s`
          }
        });
        await userInsertPromise;
        const activeAtts = await hydrateAttachmentsForModel(rawAtts);
        const vidRes = await generateUniversalVideo({
          prompt: promptText,
          aspectRatio: body.videoOptions?.aspectRatio || "16:9",
          durationSeconds: body.videoOptions?.durationSeconds || 3,
          model: body.videoOptions?.model || "auto",
          filter: body.videoOptions?.filter || "original",
          speed: body.videoOptions?.speed || 1,
          captionText: body.videoOptions?.captionText || "",
          useUploadedImage: activeAtts.some((a) => a.mimeType.startsWith("image/")),
          attachments: activeAtts
        });
        const projectLabel = convRecord.projectName || convRecord.title.slice(0, 60) || "V\xEDdeos KASH IA";
        const savedVideo = await insertStoredWorkspaceFile({
          userId: dbUser.id,
          conversationId: convRecord.id,
          projectName: projectLabel,
          filename: vidRes.filename,
          mimeType: vidRes.mimeType,
          language: vidRes.mimeType === "video/webm" ? "webm" : "mp4",
          content: vidRes.videoBuffer.toString("base64"),
          isBinary: true,
          sizeBytes: vidRes.videoBuffer.byteLength
        });
        sendEvent({ type: "file_created", file: savedVideo });
        const savedFilesList = [savedVideo];
        let srtMarker = "";
        if (vidRes.srtContent) {
          const [savedSrt] = await db.insert(workspaceFiles).values({
            userId: dbUser.id,
            conversationId: convRecord.id,
            projectName: projectLabel,
            filename: vidRes.filename.replace(/\.(mp4|webm)$/i, ".srt"),
            mimeType: "text/plain;charset=utf-8",
            language: "text",
            content: vidRes.srtContent,
            isBinary: false,
            sizeBytes: Buffer.byteLength(vidRes.srtContent, "utf8")
          }).returning();
          if (savedSrt) {
            sendEvent({ type: "file_created", file: savedSrt });
            savedFilesList.push(savedSrt);
            srtMarker = `
<<<SAVED_FILE:${savedSrt.id}:${savedSrt.filename}:${savedSrt.mimeType}:${savedSrt.sizeBytes}>>>`;
          }
        }
        const fileCard = `<<<SAVED_FILE:${savedVideo.id}:${savedVideo.filename}:${savedVideo.mimeType}:${savedVideo.sizeBytes}>>>`;
        const isCapCut = vidRes.modelUsed.includes("capcut");
        const assistantText = `${isCapCut ? "V\xEDdeo processado no CapCut Studio com sucesso" : "V\xEDdeo gerado com sucesso"} para: "${promptText}" (${vidRes.aspectRatio} \xB7 ${vidRes.durationSeconds}s \xB7 ${vidRes.modelUsed}).

${fileCard}${srtMarker}`;
        sendEvent({
          type: "tool_event",
          event: {
            toolName: "generate_video",
            label: isCapCut ? "CapCut Studio \xB7 Edi\xE7\xE3o de V\xEDdeo" : "V\xEDdeos IA & CapCut Studio",
            status: "completed",
            detail: `${vidRes.durationSeconds}s \xB7 ${vidRes.aspectRatio} \xB7 ${vidRes.modelUsed}`
          }
        });
        sendEvent({ type: "chunk", text: assistantText });
        const [savedAssistant2] = await db.insert(messages).values({
          conversationId: convRecord.id,
          userId: dbUser.id,
          role: "assistant",
          content: assistantText,
          toolUsed: tool,
          attachments: [],
          sources: [],
          generatedImages: []
        }).returning();
        await db.update(conversations).set({ updatedAt: /* @__PURE__ */ new Date(), activeTool: tool, model }).where(eq10(conversations.id, convRecord.id));
        await recordUsageLog({
          userId: dbUser.id,
          actionType: "video",
          modelId: vidRes.modelUsed,
          inputTokens: estimateTokens(promptText),
          outputTokens: 600,
          detail: `V\xEDdeo no chat (${vidRes.aspectRatio}, ${vidRes.durationSeconds}s, ${vidRes.modelUsed})`
        }).catch(() => void 0);
        sendEvent({
          type: "done",
          assistantMessage: savedAssistant2,
          savedFiles: savedFilesList,
          newMemories: []
        });
        return res.end();
      } catch (vidErr) {
        await userInsertPromise.catch(() => void 0);
        const msg = vidErr instanceof Error ? vidErr.message : "Os motores gratuitos de v\xEDdeo est\xE3o temporariamente ocupados no momento. Tente novamente em instantes.";
        sendEvent({ type: "error", error: msg });
        return res.end();
      }
    }
    const currentUserContent = body.regenerateFromMessageId || continueTarget ? activeUserMsg?.content || rawMessage : rawMessage;
    const rawUserAttachments = await hydrateAttachmentsForModel(
      body.regenerateFromMessageId || continueTarget ? activeUserMsg?.attachments || [] : attachments
    );
    const currentUserAttachments = await enrichAttachmentsForAnyModel(
      rawUserAttachments,
      modelCfg.supportsMultimodal
    );
    const recentPriorHydrated = await Promise.all(
      priorHistory.map(async (m, idx) => {
        const atts = m.attachments || [];
        const needsHydration = idx >= priorHistory.length - 4 && atts.some((a) => !a.dataBase64 && typeof a.mediaAssetId === "number");
        return {
          role: m.role,
          content: m.content,
          attachments: needsHydration ? await hydrateAttachmentsForModel(atts) : atts
        };
      })
    );
    const rawTurnHistory = continueTarget ? [
      ...recentPriorHydrated,
      {
        role: "assistant",
        content: continueTarget.content || "",
        attachments: []
      },
      {
        role: "user",
        content: "Continue exatamente de onde a resposta anterior foi interrompida, preservando o mesmo estilo, racioc\xEDnio e formata\xE7\xE3o Markdown/c\xF3digo/matem\xE1tica, sem repetir o conte\xFAdo j\xE1 escrito.",
        attachments: []
      }
    ] : body.regenerateFromMessageId ? recentPriorHydrated.map((m, idx) => ({
      role: m.role,
      content: m.content,
      attachments: idx === recentPriorHydrated.length - 1 ? currentUserAttachments : m.attachments
    })) : [
      ...recentPriorHydrated,
      {
        role: "user",
        content: currentUserContent,
        attachments: currentUserAttachments
      }
    ];
    const fullTurnHistory = compactHistoryForContext(rawTurnHistory, 48e3);
    const enableGoogleSearch = tool === "web_search" || Boolean(body.useWebSearch);
    const effectiveThinkingLevel = resolveEffectiveThinkingLevel(modelCfg, {
      message: currentUserContent,
      tool,
      attachmentsCount: currentUserAttachments.length
    });
    const lowerForMemory = currentUserContent.toLowerCase();
    const hasMemoryCue = /\b(lembr|memoriz|meu nome|me chamo|prefiro|gosto de|odeio|trabalho como|sou |moro em|meu projeto|estudo|objetivo|sempre responda|nunca use)\b/i.test(
      lowerForMemory
    );
    let shouldExtractMemory = userPrefs.memoryEnabled && !body.regenerateFromMessageId && !continueTarget && currentUserContent.trim().length >= 24 && hasMemoryCue;
    if (shouldExtractMemory) {
      const memQuota = await checkUserQuota(dbUser.id, "memory_create");
      if (!memQuota.allowed) {
        shouldExtractMemory = false;
      }
    }
    const memoryExtractionPromise = shouldExtractMemory ? extractMemoriesFromTurn({
      userMessage: currentUserContent,
      existingMemories: activeMemories.map((m) => m.content)
    }).then(async (extracted) => {
      if (!extracted.length) return [];
      const inserted = await Promise.all(
        extracted.map(
          (mem) => db.insert(memories).values({
            userId: dbUser.id,
            content: mem.content,
            category: mem.category,
            sourceConversationId: convRecord.id,
            active: true
          }).returning().then(([row]) => row)
        )
      );
      return inserted.filter(Boolean);
    }).catch(() => []) : Promise.resolve([]);
    await userInsertPromise;
    if (clientClosed || activeAttemptController.signal.aborted) {
      return res.end();
    }
    const toolCtx = {
      userId: dbUser.id,
      conversationId: convRecord.id,
      projectTitle: convRecord.projectName || convRecord.title.slice(0, 60) || "Projeto KASH",
      modelId: model,
      attachments: currentUserAttachments,
      imageOptions: body.imageOptions,
      videoOptions: body.videoOptions,
      collectedSources: /* @__PURE__ */ new Map(),
      collectedImages: [],
      collectedSavedFiles: [],
      signal: activeAttemptController.signal,
      onToolEvent: (ev) => sendEvent({ type: "tool_event", event: ev }),
      onFileCreated: (file) => sendEvent({ type: "file_created", file })
    };
    let streamedTextBuffer = "";
    const runResult = await runUniversalChatWithTools({
      modelCfg,
      effectiveThinkingLevel,
      systemInstruction,
      history: fullTurnHistory,
      enableGoogleSearch,
      toolCtx,
      onChunk: (piece) => {
        if (piece) {
          streamedTextBuffer += piece;
          if (!clientClosed && !activeAttemptController.signal.aborted) {
            sendEvent({ type: "chunk", text: piece });
          }
        }
      },
      signal: activeAttemptController.signal
    });
    if (runResult.aborted || activeAttemptController.signal.aborted || reqEntry.interruptedByUser || clientClosed) {
      const partialCandidate = (streamedTextBuffer || runResult.fullText || "").trimEnd();
      let savedPartial = null;
      if (partialCandidate.trim().length > 0) {
        try {
          if (continueTarget) {
            const mergedPartial = mergeContinuationText(continueTarget.content || "", partialCandidate);
            const [updatedPartial] = await db.update(messages).set({
              content: mergedPartial,
              isPartial: true
            }).where(and8(eq10(messages.id, continueTarget.id), eq10(messages.userId, dbUser.id))).returning();
            savedPartial = updatedPartial || null;
          } else {
            const [insertedPartial] = await db.insert(messages).values({
              conversationId: convRecord.id,
              userId: dbUser.id,
              role: "assistant",
              content: partialCandidate,
              toolUsed: tool,
              attachments: [],
              sources: runResult.sources,
              generatedImages: [],
              isPartial: true
            }).returning();
            savedPartial = insertedPartial || null;
          }
          await db.update(conversations).set({ updatedAt: /* @__PURE__ */ new Date(), activeTool: tool, model }).where(eq10(conversations.id, convRecord.id));
        } catch {
          savedPartial = null;
        }
      }
      sendEvent({
        type: "aborted",
        requestId,
        assistantMessage: savedPartial,
        continuedMessageId: continueTarget?.id
      });
      return res.end();
    }
    let fullText = runResult.fullText;
    const sources = runResult.sources;
    const generatedImages = await offloadGeneratedImages({
      userId: dbUser.id,
      conversationId: convRecord.id,
      images: runResult.images
    });
    if (sources.length > 0) {
      sendEvent({ type: "sources", sources });
    }
    if (generatedImages.length > 0) {
      sendEvent({ type: "images", images: generatedImages });
    }
    if (!fullText.trim()) {
      fullText = generatedImages.length > 0 ? "Imagem gerada com sucesso." : runResult.savedFiles.length > 0 ? "Arquivos gerados e disponibilizados para download na Biblioteca." : continueTarget ? "" : "N\xE3o obtive conte\xFAdo textual para esta resposta. Tente reformular sua pergunta.";
      if (fullText) {
        sendEvent({ type: "chunk", text: fullText });
      }
    }
    const extractedFiles = extractGeneratedFiles(fullText);
    const inlineSavedFiles = extractedFiles.length ? await Promise.all(
      extractedFiles.map((f) => {
        const safeName = sanitizeFilename(f.filename);
        const mimeType = guessMimeType(safeName);
        const lang = guessLanguage(safeName, f.language);
        return db.insert(workspaceFiles).values({
          userId: dbUser.id,
          conversationId: convRecord.id,
          projectName: convRecord.projectName || convRecord.title.slice(0, 60) || "Projeto KASH",
          filename: safeName,
          mimeType,
          language: lang,
          content: f.content,
          isBinary: false,
          sizeBytes: Buffer.byteLength(f.content, "utf8")
        }).returning().then(([row]) => {
          sendEvent({ type: "file_created", file: row });
          return row;
        });
      })
    ) : [];
    if (extractedFiles.length >= 2 && !runResult.savedFiles.some((f) => f.filename.toLowerCase().endsWith(".zip"))) {
      const projTitle = convRecord.projectName || convRecord.title.slice(0, 50) || "projeto_kash";
      const zipBase = projTitle.toLowerCase().replace(/[^a-z0-9-_]+/g, "_") || "projeto_kash";
      const zipDoc = await generateRealDocument({
        format: "zip",
        filename: `${zipBase}.zip`,
        title: projTitle,
        files: extractedFiles.map((ef) => ({ path: ef.filename, content: ef.content }))
      });
      const zipRow = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: convRecord.id,
        projectName: projTitle,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: "zip",
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes
      });
      inlineSavedFiles.push(zipRow);
      sendEvent({ type: "file_created", file: zipRow });
    }
    const allSavedFiles = [...runResult.savedFiles, ...inlineSavedFiles];
    const autoZipFiles = inlineSavedFiles.filter((f) => f.isBinary);
    const toolFileCards = [...runResult.savedFiles, ...autoZipFiles].filter((f) => !fullText.includes(`<<<SAVED_FILE:${f.id}:`)).map(
      (f) => `<<<SAVED_FILE:${f.id}:${f.filename}:${f.mimeType}:${f.sizeBytes}>>>`
    );
    const finalChunkContent = toolFileCards.length ? `${fullText}

${toolFileCards.join("\n")}` : fullText;
    let savedAssistant;
    if (continueTarget) {
      const mergedFinal = mergeContinuationText(continueTarget.content || "", finalChunkContent);
      const mergedSources = Array.from(
        new Map(
          [...continueTarget.sources || [], ...sources].map((s) => [s.uri, s])
        ).values()
      );
      const mergedImages = Array.from(
        /* @__PURE__ */ new Set([...continueTarget.generatedImages || [], ...generatedImages])
      );
      const [[updatedRow]] = await Promise.all([
        db.update(messages).set({
          content: mergedFinal,
          sources: mergedSources,
          generatedImages: mergedImages,
          isPartial: false
        }).where(and8(eq10(messages.id, continueTarget.id), eq10(messages.userId, dbUser.id))).returning(),
        db.update(conversations).set({ updatedAt: /* @__PURE__ */ new Date(), activeTool: tool, model }).where(eq10(conversations.id, convRecord.id))
      ]);
      savedAssistant = updatedRow;
    } else {
      const [[insertedRow]] = await Promise.all([
        db.insert(messages).values({
          conversationId: convRecord.id,
          userId: dbUser.id,
          role: "assistant",
          content: finalChunkContent,
          toolUsed: tool,
          attachments: [],
          sources,
          generatedImages,
          isPartial: false
        }).returning(),
        db.update(conversations).set({ updatedAt: /* @__PURE__ */ new Date(), activeTool: tool, model }).where(eq10(conversations.id, convRecord.id))
      ]);
      savedAssistant = insertedRow;
    }
    const newMemories = shouldExtractMemory ? await Promise.race([
      memoryExtractionPromise,
      new Promise(
        (resolve) => setTimeout(() => resolve([]), 30)
      )
    ]) : [];
    await recordUsageLog({
      userId: dbUser.id,
      actionType: "chat",
      modelId: runResult.providerUsed || model,
      inputTokens: estimateTokens(systemInstruction + currentUserContent),
      outputTokens: estimateTokens(finalChunkContent),
      detail: `Chat \xB7 ${tool}`
    }).catch(() => void 0);
    sendEvent({
      type: "done",
      requestId,
      assistantMessage: savedAssistant,
      continuedMessageId: continueTarget?.id,
      savedFiles: allSavedFiles,
      newMemories
    });
    res.end();
  } catch (error) {
    if (reqEntry.interruptedByUser || activeAttemptController.signal.aborted || clientClosed) {
      sendEvent({ type: "aborted", requestId, assistantMessage: null });
      return res.end();
    }
    const formatted = formatGeminiError(error);
    if ([403, 404, 429, 503].includes(formatted.status)) {
      console.warn(`[IA ${formatted.status}] (${requestId}) ${formatted.message}`);
    } else {
      console.error(`Erro no streaming IA (${requestId}):`, error);
    }
    sendEvent({ type: "error", requestId, error: formatted.message });
    res.end();
  } finally {
    res.off("close", onConnectionClosed);
    req.off("aborted", onConnectionClosed);
    activeChatRequests.delete(requestId);
    if (convKey && activeConvRequestKey.get(convKey) === requestId) {
      activeConvRequestKey.delete(convKey);
    }
  }
});
app.post("/api/images/generate", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const imgFeature = await checkUserFeatureAccess(dbUser.id, "image_generation");
    if (!imgFeature.allowed) {
      return res.status(403).json({
        error: imgFeature.reason || "Gera\xE7\xE3o de imagens indispon\xEDvel neste plano.",
        upgradeRequired: true,
        requiredPlan: imgFeature.requiredPlan || "pro"
      });
    }
    const quota = await checkUserQuota(dbUser.id, "image");
    if (!quota.allowed) {
      return res.status(429).json({
        error: quota.reason || "Cota de gera\xE7\xE3o de imagens atingida.",
        upgradeRequired: true
      });
    }
    const { prompt, aspectRatio, style, quality, model, referenceImageBase64, referenceMimeType } = req.body;
    if (!prompt?.trim()) {
      return res.status(400).json({ error: "Descreva a imagem que deseja gerar." });
    }
    const allowedRatios = ["1:1", "3:4", "4:3", "9:16", "16:9"];
    const safeRatio = allowedRatios.includes(aspectRatio || "") ? aspectRatio : "1:1";
    const refAtts = referenceImageBase64 && referenceMimeType ? [
      {
        id: "ref-img",
        name: "reference",
        mimeType: referenceMimeType,
        sizeBytes: referenceImageBase64.length,
        dataBase64: referenceImageBase64
      }
    ] : [];
    const imgRes = await generateUniversalImage({
      prompt: prompt.trim(),
      style: style || "padrao",
      aspectRatio: safeRatio,
      quality: quality === "alta" ? "alta" : "padrao",
      model: model || "auto",
      useUploadedImage: refAtts.length > 0,
      attachments: refAtts
    });
    await recordUsageLog({
      userId: dbUser.id,
      actionType: "image",
      modelId: imgRes.modelUsed || "gemini-3.1-flash-lite-image",
      inputTokens: estimateTokens(prompt),
      outputTokens: 320,
      detail: `Gera\xE7\xE3o direta (${safeRatio})`
    }).catch(() => void 0);
    res.json({ images: imgRes.images, caption: imgRes.caption, modelUsed: imgRes.modelUsed });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});
app.post("/api/audio/transcribe", requireAuth, async (req, res) => {
  try {
    const { audioBase64, mimeType } = req.body;
    if (!audioBase64) {
      return res.status(400).json({ error: "\xC1udio n\xE3o enviado." });
    }
    const response = await withRetry(
      () => ai.models.generateContent({
        model: "gemini-3.5-transcribe",
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || "audio/webm",
                data: audioBase64
              }
            },
            {
              text: "Transcreva fielmente este \xE1udio em portugu\xEAs brasileiro. Retorne apenas a transcri\xE7\xE3o limpa sem coment\xE1rios extras."
            }
          ]
        }
      })
    );
    res.json({ text: (response.text || "").trim() });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});
app.post("/api/audio/tts", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { text: text2, voiceName } = req.body;
    if (!text2?.trim()) {
      return res.status(400).json({ error: "Texto vazio para leitura." });
    }
    const cleanText = text2.replace(/<<<FILE:[\s\S]*?<<<END_FILE>>>/g, "Arquivo gerado na \xE1rea de trabalho.").replace(/```[\s\S]*?```/g, "Bloco de c\xF3digo.").replace(/[#*_`>]/g, "").trim().slice(0, 2500);
    const safeVoice = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"].includes(
      voiceName || ""
    ) ? voiceName : dbUser.preferences?.voiceName || "Kore";
    const response = await withRetry(
      () => ai.models.generateContent({
        model: "gemini-3.8-flash-lite-tts",
        contents: [
          {
            role: "user",
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: "Natural, claro e expressivo em portugu\xEAs brasileiro"
                }
              }
            ]
          }
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: safeVoice }
            }
          }
        }
      })
    );
    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      return res.status(502).json({ error: "N\xE3o foi poss\xEDvel sintetizar a voz neste momento." });
    }
    res.json({
      audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
      voiceName: safeVoice
    });
  } catch (error) {
    const formatted = formatGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});
app.get("/api/memories", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const list = await db.select().from(memories).where(eq10(memories.userId, dbUser.id)).orderBy(desc7(memories.updatedAt));
    res.json({ memories: list });
  } catch (error) {
    console.error("Erro ao listar mem\xF3rias:", error);
    res.status(500).json({ error: "Falha ao carregar mem\xF3rias." });
  }
});
app.post("/api/memories", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { content, category, projectName } = req.body;
    if (!content?.trim()) {
      return res.status(400).json({ error: "Informe o conte\xFAdo da mem\xF3ria." });
    }
    const memQuota = await checkUserQuota(dbUser.id, "memory_create");
    if (!memQuota.allowed) {
      return res.status(403).json({
        error: memQuota.reason || "Limite de mem\xF3rias do plano gratuito atingido.",
        upgradeRequired: true,
        requiredPlan: "pro"
      });
    }
    if (typeof projectName === "string" && projectName.trim()) {
      const advMem = await checkUserFeatureAccess(dbUser.id, "advanced_memory");
      if (!advMem.allowed) {
        return res.status(403).json({
          error: advMem.reason || "Mem\xF3ria segmentada por projeto requer o plano KASH PRO ou ULTRA.",
          upgradeRequired: true,
          requiredPlan: "pro"
        });
      }
    }
    const safeCategory = ["perfil", "preferencia", "projeto", "estudo", "geral"].includes(
      category || ""
    ) ? category : "geral";
    const [created] = await db.insert(memories).values({
      userId: dbUser.id,
      content: content.trim().slice(0, 600),
      category: safeCategory,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : "",
      active: true
    }).returning();
    res.status(201).json({ memory: created });
  } catch (error) {
    console.error("Erro ao criar mem\xF3ria:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel salvar a mem\xF3ria." });
  }
});
app.patch("/api/memories/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(memories).where(and8(eq10(memories.id, id), eq10(memories.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: "Mem\xF3ria n\xE3o encontrada." });
    const { content, category, active, projectName } = req.body;
    const [updated] = await db.update(memories).set({
      content: typeof content === "string" && content.trim() ? content.trim().slice(0, 600) : existing.content,
      category: ["perfil", "preferencia", "projeto", "estudo", "geral"].includes(category || "") ? category : existing.category,
      projectName: typeof projectName === "string" ? projectName.trim().slice(0, 80) : existing.projectName,
      active: typeof active === "boolean" ? active : existing.active,
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and8(eq10(memories.id, id), eq10(memories.userId, dbUser.id))).returning();
    res.json({ memory: updated });
  } catch (error) {
    console.error("Erro ao atualizar mem\xF3ria:", error);
    res.status(500).json({ error: "Erro ao atualizar mem\xF3ria." });
  }
});
app.delete("/api/memories/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(memories).where(and8(eq10(memories.id, id), eq10(memories.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Mem\xF3ria n\xE3o encontrada." });
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao excluir mem\xF3ria:", error);
    res.status(500).json({ error: "Erro ao excluir mem\xF3ria." });
  }
});
app.delete("/api/memories", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    await db.delete(memories).where(eq10(memories.userId, dbUser.id));
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao limpar mem\xF3rias:", error);
    res.status(500).json({ error: "Erro ao limpar mem\xF3rias." });
  }
});
app.get("/api/files", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const list = await db.select({
      id: workspaceFiles.id,
      userId: workspaceFiles.userId,
      conversationId: workspaceFiles.conversationId,
      projectName: workspaceFiles.projectName,
      folderPath: workspaceFiles.folderPath,
      filename: workspaceFiles.filename,
      mimeType: workspaceFiles.mimeType,
      language: workspaceFiles.language,
      content: sql4`CASE WHEN ${workspaceFiles.isBinary} OR ${workspaceFiles.mediaAssetId} IS NOT NULL OR ${workspaceFiles.sizeBytes} > 65536 THEN '' ELSE ${workspaceFiles.content} END`,
      isBinary: workspaceFiles.isBinary,
      sizeBytes: workspaceFiles.sizeBytes,
      mediaAssetId: workspaceFiles.mediaAssetId,
      mediaUrl: workspaceFiles.mediaUrl,
      hasContent: sql4`${workspaceFiles.sizeBytes} > 0`,
      createdAt: workspaceFiles.createdAt,
      updatedAt: workspaceFiles.updatedAt
    }).from(workspaceFiles).where(eq10(workspaceFiles.userId, dbUser.id)).orderBy(desc7(workspaceFiles.updatedAt));
    res.json({ files: list });
  } catch (error) {
    console.error("Erro ao listar arquivos:", error);
    res.status(500).json({ error: "Falha ao carregar arquivos da \xE1rea de trabalho." });
  }
});
app.get("/api/files/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [file] = await db.select().from(workspaceFiles).where(and8(eq10(workspaceFiles.id, id), eq10(workspaceFiles.userId, dbUser.id))).limit(1);
    if (!file) return res.status(404).json({ error: "Arquivo n\xE3o encontrado." });
    res.json({
      file: {
        ...file,
        content: file.isBinary ? "" : file.content,
        hasContent: file.sizeBytes > 0
      }
    });
  } catch (error) {
    console.error("Erro ao carregar arquivo:", error);
    res.status(500).json({ error: "Falha ao carregar arquivo." });
  }
});
app.post("/api/files", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const { filename, projectName, folderPath, content, language, mimeType, conversationId } = req.body;
    if (!filename?.trim()) {
      return res.status(400).json({ error: "Nome do arquivo \xE9 obrigat\xF3rio." });
    }
    const safeName = sanitizeFilename(filename);
    const bodyText = typeof content === "string" ? content : "";
    const [created] = await db.insert(workspaceFiles).values({
      userId: dbUser.id,
      conversationId: typeof conversationId === "number" ? conversationId : null,
      projectName: typeof projectName === "string" && projectName.trim() ? projectName.trim().slice(0, 80) : "Projeto Principal",
      folderPath: typeof folderPath === "string" && folderPath.trim() ? `/${folderPath.trim().replace(/^\/+|\/+$/g, "")}` : "/",
      filename: safeName,
      mimeType: mimeType || guessMimeType(safeName),
      language: language || guessLanguage(safeName),
      content: bodyText,
      isBinary: false,
      sizeBytes: Buffer.byteLength(bodyText, "utf8")
    }).returning();
    res.status(201).json({ file: created });
  } catch (error) {
    console.error("Erro ao salvar arquivo:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel criar o arquivo." });
  }
});
app.get("/api/files/:id/download", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [file] = await db.select().from(workspaceFiles).where(and8(eq10(workspaceFiles.id, id), eq10(workspaceFiles.userId, dbUser.id))).limit(1);
    if (!file) {
      return res.status(404).json({ error: "Arquivo n\xE3o encontrado." });
    }
    const buffer = await readWorkspaceFileBuffer(file);
    const forceAttachment = req.query.inline !== "1";
    return sendBufferWithRange(req, res, buffer, file.mimeType, file.filename, {
      forceAttachment,
      cacheImmutable: false
    });
  } catch (error) {
    console.error("Erro ao baixar arquivo:", error);
    res.status(500).json({ error: "Falha ao baixar arquivo." });
  }
});
app.post("/api/tools/execute", requireAuth, async (req, res) => {
  const startedAt = Date.now();
  const dbUser = req.dbUser;
  try {
    const { action, payload } = req.body;
    const data = payload && typeof payload === "object" ? payload : {};
    checkToolRateLimit(dbUser.id, "tool");
    if (action === "calculator") {
      const calc = runSmartCalculator(String(data.expression || ""));
      logToolAudit({
        userId: dbUser.id,
        modelId: "direct-tool",
        toolName: "smart_calculator",
        status: calc.ok ? "success" : "error",
        durationMs: Date.now() - startedAt,
        detail: calc.expression
      });
      return res.json(calc);
    }
    if (action === "sandbox") {
      const appAccess = await checkUserFeatureAccess(dbUser.id, "app_builder");
      if (!appAccess.allowed) {
        return res.status(403).json({
          error: appAccess.reason || "Sandbox de c\xF3digo requer o plano KASH PRO ou ULTRA.",
          upgradeRequired: true,
          requiredPlan: appAccess.requiredPlan || "pro"
        });
      }
      checkToolRateLimit(dbUser.id, "sandbox");
      const result = await runIsolatedCodeSandboxAsync({
        code: String(data.code || ""),
        language: typeof data.language === "string" ? data.language : "javascript"
      });
      logToolAudit({
        userId: dbUser.id,
        modelId: "direct-tool",
        toolName: "execute_code_sandbox",
        status: result.ok ? "success" : "error",
        durationMs: result.durationMs
      });
      return res.json(result);
    }
    if (action === "convert_file") {
      const docAccess = await checkUserFeatureAccess(dbUser.id, "document_generation");
      if (!docAccess.allowed) {
        return res.status(403).json({
          error: docAccess.reason || "Convers\xE3o de documentos requer o plano KASH PRO ou ULTRA.",
          upgradeRequired: true,
          requiredPlan: docAccess.requiredPlan || "pro"
        });
      }
      const fileId = Number(data.fileId);
      const targetFormat = String(data.targetFormat || "pdf").toLowerCase();
      if (!Number.isInteger(fileId)) {
        return res.status(400).json({ error: "Arquivo inv\xE1lido." });
      }
      const [source] = await db.select().from(workspaceFiles).where(and8(eq10(workspaceFiles.id, fileId), eq10(workspaceFiles.userId, dbUser.id))).limit(1);
      if (!source) return res.status(404).json({ error: "Arquivo n\xE3o encontrado." });
      if (source.isBinary) {
        return res.status(400).json({ error: "Selecione um arquivo textual/c\xF3digo para converter." });
      }
      const generated = await generateRealDocument({
        format: targetFormat,
        filename: source.filename,
        title: source.filename,
        content: source.content
      });
      const saved = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: source.conversationId,
        projectName: source.projectName,
        filename: generated.filename,
        mimeType: generated.mimeType,
        language: generated.language,
        content: generated.storedContent,
        isBinary: generated.isBinary,
        sizeBytes: generated.sizeBytes
      });
      return res.status(201).json({ file: saved });
    }
    if (action === "generate_document") {
      const docAccess = await checkUserFeatureAccess(dbUser.id, "document_generation");
      if (!docAccess.allowed) {
        return res.status(403).json({
          error: docAccess.reason || "Gera\xE7\xE3o de documentos requer o plano KASH PRO ou ULTRA.",
          upgradeRequired: true,
          requiredPlan: docAccess.requiredPlan || "pro"
        });
      }
      const ctx = {
        userId: dbUser.id,
        conversationId: typeof data.conversationId === "number" ? data.conversationId : 0,
        projectTitle: typeof data.projectName === "string" ? data.projectName : "Documentos KASH",
        modelId: "direct-tool",
        attachments: [],
        collectedSources: /* @__PURE__ */ new Map(),
        collectedImages: [],
        collectedSavedFiles: []
      };
      const result = await executeKashTool("generate_document", data, ctx);
      if (!result.ok) {
        return res.status(400).json({ error: String(result.data.error || "Falha ao gerar arquivo.") });
      }
      return res.status(201).json({
        result: result.data,
        file: ctx.collectedSavedFiles[0] || null
      });
    }
    if (action === "export_android_zip") {
      const appAccess = await checkUserFeatureAccess(dbUser.id, "app_builder");
      if (!appAccess.allowed) {
        return res.status(403).json({
          error: appAccess.reason || "Exporta\xE7\xE3o Android APK requer o plano KASH PRO ou ULTRA.",
          upgradeRequired: true,
          requiredPlan: appAccess.requiredPlan || "pro"
        });
      }
      const projectName = typeof data.projectName === "string" && data.projectName.trim() ? data.projectName.trim() : "MeuAppKash";
      const userFiles = await db.select().from(workspaceFiles).where(eq10(workspaceFiles.userId, dbUser.id));
      const projectFiles = userFiles.filter(
        (f) => !f.isBinary && (projectName === "Todos" || f.projectName === projectName)
      );
      if (!projectFiles.length) {
        return res.status(400).json({ error: "Nenhum arquivo de c\xF3digo encontrado neste projeto." });
      }
      const scaffolded = buildAndroidCapacitorScaffold({
        appName: projectName,
        packageId: typeof data.packageId === "string" ? data.packageId : "com.kashia.app",
        files: projectFiles.map((f) => ({ path: f.filename, content: f.content }))
      });
      const slug = projectName.toLowerCase().replace(/[^a-z0-9-_]+/g, "_") || "android_kash";
      const zipDoc = await generateRealDocument({
        format: "zip",
        filename: `${slug}_android_apk.zip`,
        title: projectName,
        files: scaffolded
      });
      const saved = await insertStoredWorkspaceFile({
        userId: dbUser.id,
        conversationId: null,
        projectName,
        filename: zipDoc.filename,
        mimeType: zipDoc.mimeType,
        language: "zip",
        content: zipDoc.storedContent,
        isBinary: true,
        sizeBytes: zipDoc.sizeBytes
      });
      return res.status(201).json({ file: saved });
    }
    return res.status(400).json({ error: "A\xE7\xE3o de ferramenta inv\xE1lida." });
  } catch (error) {
    console.error("Erro em /api/tools/execute:", error);
    res.status(500).json({
      error: error instanceof Error ? error.message : "Falha ao executar ferramenta."
    });
  }
});
app.patch("/api/files/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const [existing] = await db.select().from(workspaceFiles).where(and8(eq10(workspaceFiles.id, id), eq10(workspaceFiles.userId, dbUser.id)));
    if (!existing) return res.status(404).json({ error: "Arquivo n\xE3o encontrado." });
    const { filename, projectName, folderPath, content } = req.body;
    const nextFilename = filename?.trim() ? sanitizeFilename(filename) : existing.filename;
    const nextContent = !existing.isBinary && typeof content === "string" ? content : existing.content;
    const [updated] = await db.update(workspaceFiles).set({
      filename: nextFilename,
      projectName: projectName?.trim() ? projectName.trim().slice(0, 80) : existing.projectName,
      folderPath: typeof folderPath === "string" ? folderPath.trim() ? `/${folderPath.trim().replace(/^\/+|\/+$/g, "")}` : "/" : existing.folderPath,
      content: nextContent,
      language: existing.isBinary ? existing.language : guessLanguage(nextFilename, existing.language),
      mimeType: existing.isBinary ? existing.mimeType : guessMimeType(nextFilename),
      sizeBytes: existing.isBinary ? existing.sizeBytes : Buffer.byteLength(nextContent, "utf8"),
      updatedAt: /* @__PURE__ */ new Date()
    }).where(and8(eq10(workspaceFiles.id, id), eq10(workspaceFiles.userId, dbUser.id))).returning();
    res.json({ file: updated });
  } catch (error) {
    console.error("Erro ao atualizar arquivo:", error);
    res.status(500).json({ error: "N\xE3o foi poss\xEDvel atualizar o arquivo." });
  }
});
app.delete("/api/files/:id", requireAuth, async (req, res) => {
  try {
    const dbUser = req.dbUser;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ error: "ID inv\xE1lido." });
    const deleted = await db.delete(workspaceFiles).where(and8(eq10(workspaceFiles.id, id), eq10(workspaceFiles.userId, dbUser.id))).returning();
    if (!deleted.length) return res.status(404).json({ error: "Arquivo n\xE3o encontrado." });
    await cleanupOrphanMediaAsset(dbUser.id, deleted[0].mediaAssetId ?? null).catch(
      () => void 0
    );
    res.json({ ok: true });
  } catch (error) {
    console.error("Erro ao excluir arquivo:", error);
    res.status(500).json({ error: "Erro ao excluir arquivo." });
  }
});
app.use("/api", platformRouter);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Rota de API n\xE3o encontrada." });
});
app.use(
  "/api",
  (err, _req, res, _next) => {
    const status = typeof err?.status === "number" && err.status >= 400 ? err.status : 500;
    res.status(status).json({
      error: err?.message || "Erro interno ao processar requisi\xE7\xE3o da API."
    });
  }
);
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    process.env.DISABLE_HMR = "true";
    let viteMw = null;
    const viteReadyPromise = import("vite").then(
      ({ createServer: createViteServer }) => createViteServer({
        server: { middlewareMode: true, hmr: false, watch: null },
        appType: "spa"
      })
    ).then((vite) => {
      viteMw = vite.middlewares;
      return vite.middlewares;
    });
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      res.send(`const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url) {
  return url;
}
const BaseEl = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};
export class ErrorOverlay extends BaseEl {}
`);
    });
    app.use((req, res, next) => {
      if (req.method === "GET" && req.headers.accept?.includes("text/html")) {
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
      }
      if (viteMw) return viteMw(req, res, next);
      viteReadyPromise.then((mw) => mw(req, res, next)).catch(next);
    });
  } else {
    const distPath = path2.resolve(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path2.basename(filePath);
          if (base === "sw.js" || base === "manifest.webmanifest" || base === "index.html") {
            res.setHeader("Cache-Control", "no-cache, must-revalidate");
          } else if (filePath.includes(`${path2.sep}assets${path2.sep}`)) {
            res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          }
        }
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      const indexHtml = path2.join(distPath, "index.html");
      if (fs2.existsSync(indexHtml)) {
        res.setHeader("Cache-Control", "no-cache, must-revalidate");
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build not found");
      }
    });
  }
  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`KASH IA server listening on http://0.0.0.0:${PORT}`);
  });
  attachLiveVoiceWebSocket(httpServer);
  startAutomationScheduler();
  triggerProviderAvailabilityProbe(false);
}
startServer().catch((err) => {
  console.error("Failed to start KASH IA server:", err);
  process.exit(1);
});
