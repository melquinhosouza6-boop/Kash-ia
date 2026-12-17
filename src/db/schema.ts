import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface UserPreferences {
  responseTone: 'equilibrado' | 'conciso' | 'detalhado' | 'tecnico';
  responseLanguage: string;
  defaultModel: string;
  accentColor: 'emerald' | 'electric' | 'violet' | 'white' | 'carbon';
  surfaceTheme?: 'carbon-black' | 'carbon-gray';
  chatWallpaper?: 'none' | 'aurora' | 'midnight' | 'violet-mist' | 'emerald-mist' | 'ocean' | 'custom';
  chatWallpaperImage?: string;
  voiceName: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr';
  autoReadResponses: boolean;
  speechRate: number;
  memoryEnabled: boolean;
  customInstructions: string;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  responseTone: 'equilibrado',
  responseLanguage: 'pt-BR',
  defaultModel: 'gemini-4-hydrogen',
  accentColor: 'emerald',
  surfaceTheme: 'carbon-black',
  chatWallpaper: 'none',
  chatWallpaperImage: '',
  voiceName: 'Kore',
  autoReadResponses: false,
  speechRate: 1.0,
  memoryEnabled: true,
  customInstructions: '',
};

export interface MessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  dataBase64?: string;
  textPreview?: string;
  mediaAssetId?: number;
  mediaUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ProjectTask {
  id: string;
  title: string;
  done: boolean;
  priority: 'baixa' | 'media' | 'alta';
}

export interface AgentStepResult {
  agentId: number;
  agentName: string;
  role: string;
  modelId: string;
  output: string;
  durationMs: number;
  status: 'completed' | 'error';
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').default('').notNull(),
  displayName: text('display_name').default('Usuário').notNull(),
  avatarUrl: text('avatar_url').default('').notNull(),
  role: text('role').default('user').notNull(),
  preferences: jsonb('preferences')
    .$type<UserPreferences>()
    .default(DEFAULT_USER_PREFERENCES)
    .notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  activeTool: text('active_tool').default('chat').notNull(),
  model: text('model').default('gemini-4-hydrogen').notNull(),
  pinned: boolean('pinned').default(false).notNull(),
  archived: boolean('archived').default(false).notNull(),
  locked: boolean('locked').default(false).notNull(),
  projectName: text('project_name').default('').notNull(),
  shareToken: text('share_token').default('').notNull(),
  contextSummary: text('context_summary').default('').notNull(),
  summarizedUpToMessageId: integer('summarized_up_to_message_id').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull(),
    content: text('content').notNull(),
    toolUsed: text('tool_used').default('chat').notNull(),
    attachments: jsonb('attachments')
      .$type<MessageAttachment[]>()
      .default([])
      .notNull(),
    sources: jsonb('sources').$type<GroundingSource[]>().default([]).notNull(),
    generatedImages: jsonb('generated_images')
      .$type<string[]>()
      .default([])
      .notNull(),
    isPartial: boolean('is_partial').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('messages_conv_id_id_idx').on(table.conversationId, table.id),
    index('messages_user_id_created_at_idx').on(table.userId, table.createdAt),
  ]
);

export const memories = pgTable('memories', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  content: text('content').notNull(),
  category: text('category').default('geral').notNull(),
  projectName: text('project_name').default('').notNull(),
  sourceConversationId: integer('source_conversation_id'),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const mediaAssets = pgTable(
  'media_assets',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id').references(() => conversations.id, {
      onDelete: 'set null',
    }),
    messageId: integer('message_id'),
    accessToken: text('access_token').notNull(),
    kind: text('kind').default('attachment').notNull(),
    filename: text('filename').default('arquivo').notNull(),
    mimeType: text('mime_type').default('application/octet-stream').notNull(),
    sizeBytes: integer('size_bytes').default(0).notNull(),
    sha256: text('sha256').default('').notNull(),
    dataBase64: text('data_base64').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('media_assets_access_token_uidx').on(table.accessToken),
    index('media_assets_user_created_idx').on(table.userId, table.createdAt),
    index('media_assets_user_sha256_idx').on(table.userId, table.sha256),
    index('media_assets_conv_id_idx').on(table.conversationId),
  ]
);

export const workspaceFiles = pgTable(
  'workspace_files',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    conversationId: integer('conversation_id'),
    projectName: text('project_name').default('Projeto Principal').notNull(),
    folderPath: text('folder_path').default('/').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').default('text/plain').notNull(),
    language: text('language').default('text').notNull(),
    content: text('content').notNull(),
    isBinary: boolean('is_binary').default(false).notNull(),
    sizeBytes: integer('size_bytes').default(0).notNull(),
    mediaAssetId: integer('media_asset_id').references(() => mediaAssets.id, {
      onDelete: 'set null',
    }),
    mediaUrl: text('media_url').default('').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('workspace_files_user_updated_idx').on(table.userId, table.updatedAt),
    index('workspace_files_media_asset_idx').on(table.mediaAssetId),
  ]
);

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  status: text('status').default('ativo').notNull(),
  targetStack: text('target_stack').default('Web / Full-Stack').notNull(),
  instructions: text('instructions').default('').notNull(),
  tasks: jsonb('tasks').$type<ProjectTask[]>().default([]).notNull(),
  pinned: boolean('pinned').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const agents = pgTable('agents', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  description: text('description').default('').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  modelId: text('model_id').default('gemini-4-hydrogen').notNull(),
  allowedTools: jsonb('allowed_tools').$type<string[]>().default([]).notNull(),
  accentColor: text('accent_color').default('blue').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const agentRuns = pgTable('agent_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  goal: text('goal').notNull(),
  projectName: text('project_name').default('').notNull(),
  agentIds: jsonb('agent_ids').$type<number[]>().default([]).notNull(),
  steps: jsonb('steps').$type<AgentStepResult[]>().default([]).notNull(),
  finalSummary: text('final_summary').default('').notNull(),
  status: text('status').default('completed').notNull(),
  durationMs: integer('duration_ms').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const automations = pgTable('automations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  prompt: text('prompt').notNull(),
  modelId: text('model_id').default('gemini-4-hydrogen').notNull(),
  agentId: integer('agent_id'),
  projectName: text('project_name').default('').notNull(),
  integrationId: integer('integration_id'),
  scheduleType: text('schedule_type').default('interval').notNull(),
  intervalMinutes: integer('interval_minutes').default(60).notNull(),
  nextRunAt: timestamp('next_run_at'),
  lastRunAt: timestamp('last_run_at'),
  status: text('status').default('active').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const automationRuns = pgTable('automation_runs', {
  id: serial('id').primaryKey(),
  automationId: integer('automation_id')
    .references(() => automations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').default('success').notNull(),
  outputText: text('output_text').default('').notNull(),
  errorMessage: text('error_message').default('').notNull(),
  durationMs: integer('duration_ms').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  kind: text('kind').default('reminder').notNull(),
  isRead: boolean('is_read').default(false).notNull(),
  linkView: text('link_view').default('automation').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const integrations = pgTable('integrations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  providerType: text('provider_type').default('rest_api').notNull(),
  endpointUrl: text('endpoint_url').notNull(),
  httpMethod: text('http_method').default('POST').notNull(),
  headersEncrypted: text('headers_encrypted').default('').notNull(),
  headerKeys: jsonb('header_keys').$type<string[]>().default([]).notNull(),
  description: text('description').default('').notNull(),
  active: boolean('active').default(true).notNull(),
  lastStatus: text('last_status').default('Não testado').notNull(),
  lastTestedAt: timestamp('last_tested_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const marketplaceItems = pgTable('marketplace_items', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  authorUserId: integer('author_user_id'),
  authorName: text('author_name').default('KASH Oficial').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  kind: text('kind').notNull(),
  category: text('category').default('Produtividade').notNull(),
  configJson: jsonb('config_json').$type<Record<string, unknown>>().default({}).notNull(),
  installCount: integer('install_count').default(0).notNull(),
  isOfficial: boolean('is_official').default(true).notNull(),
  published: boolean('published').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceInstalls = pgTable('marketplace_installs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: integer('item_id')
    .references(() => marketplaceItems.id, { onDelete: 'cascade' })
    .notNull(),
  localEntityType: text('local_entity_type').default('agent').notNull(),
  localEntityId: integer('local_entity_id'),
  installedAt: timestamp('installed_at').defaultNow().notNull(),
});

export const userSubscriptions = pgTable('user_subscriptions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  planId: text('plan_id').default('free').notNull(),
  status: text('status').default('active').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usageLogs = pgTable('usage_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  actionType: text('action_type').notNull(),
  modelId: text('model_id').default('gemini-4-hydrogen').notNull(),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  estimatedCostUsd: integer('estimated_cost_micros').default(0).notNull(),
  detail: text('detail').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    stripeCustomerId: text('stripe_customer_id').default('').notNull(),
    stripeSubscriptionId: text('stripe_subscription_id'),
    stripePriceId: text('stripe_price_id').default('').notNull(),
    plan: text('plan').default('free').notNull(),
    billingInterval: text('billing_interval').default('none').notNull(),
    status: text('status').default('active').notNull(),
    currentPeriodStart: timestamp('current_period_start'),
    currentPeriodEnd: timestamp('current_period_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('subscriptions_user_id_uidx').on(table.userId),
    uniqueIndex('subscriptions_stripe_sub_id_uidx').on(table.stripeSubscriptionId),
    index('subscriptions_stripe_customer_id_idx').on(table.stripeCustomerId),
    index('subscriptions_status_idx').on(table.status),
  ]
);

export const paymentHistory = pgTable(
  'payment_history',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    stripeInvoiceId: text('stripe_invoice_id').notNull(),
    amount: integer('amount').default(0).notNull(),
    currency: text('currency').default('brl').notNull(),
    status: text('status').default('paid').notNull(),
    invoiceUrl: text('invoice_url').default('').notNull(),
    failureReason: text('failure_reason').default('').notNull(),
    paidAt: timestamp('paid_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('payment_history_stripe_invoice_id_uidx').on(table.stripeInvoiceId),
    index('payment_history_user_id_idx').on(table.userId),
    index('payment_history_status_idx').on(table.status),
  ]
);

export const stripeWebhookEvents = pgTable(
  'stripe_webhook_events',
  {
    id: serial('id').primaryKey(),
    stripeEventId: text('stripe_event_id').notNull(),
    eventType: text('event_type').notNull(),
    payloadSummary: jsonb('payload_summary')
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('stripe_webhook_events_event_id_uidx').on(table.stripeEventId),
    index('stripe_webhook_events_type_idx').on(table.eventType),
  ]
);

export const planConfigs = pgTable('plan_configs', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  audience: text('audience').notNull(),
  monthlyPriceCents: integer('monthly_price_cents').default(0).notNull(),
  annualPriceCents: integer('annual_price_cents').default(0).notNull(),
  currency: text('currency').default('brl').notNull(),
  stripePriceIdMonthly: text('stripe_price_id_monthly').default('').notNull(),
  stripePriceIdAnnual: text('stripe_price_id_annual').default('').notNull(),
  dailyMessages: integer('daily_messages').notNull(),
  dailyImages: integer('daily_images').notNull(),
  dailyVideos: integer('daily_videos').default(30).notNull(),
  monthlyTokens: integer('monthly_tokens').notNull(),
  maxAgents: integer('max_agents').notNull(),
  maxAutomations: integer('max_automations').notNull(),
  storageLimitMb: integer('storage_limit_mb').notNull(),
  allowedFeatures: jsonb('allowed_features').$type<string[]>().default([]).notNull(),
  features: jsonb('features').$type<string[]>().default([]).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many, one }) => ({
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
  payments: many(paymentHistory),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, {
    fields: [subscriptions.userId],
    references: [users.id],
  }),
}));

export const paymentHistoryRelations = relations(paymentHistory, ({ one }) => ({
  user: one(users, {
    fields: [paymentHistory.userId],
    references: [users.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user: one(users, {
    fields: [conversations.userId],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  user: one(users, {
    fields: [messages.userId],
    references: [users.id],
  }),
}));

export const memoriesRelations = relations(memories, ({ one }) => ({
  user: one(users, {
    fields: [memories.userId],
    references: [users.id],
  }),
}));

export const workspaceFilesRelations = relations(workspaceFiles, ({ one }) => ({
  user: one(users, {
    fields: [workspaceFiles.userId],
    references: [users.id],
  }),
  mediaAsset: one(mediaAssets, {
    fields: [workspaceFiles.mediaAssetId],
    references: [mediaAssets.id],
  }),
}));

export const mediaAssetsRelations = relations(mediaAssets, ({ one }) => ({
  user: one(users, {
    fields: [mediaAssets.userId],
    references: [users.id],
  }),
}));
