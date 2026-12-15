import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * API keys, managed by the Better Auth API key plugin (`@better-auth/api-key`).
 *
 * Two kinds share this table, told apart by `configId`:
 *
 * - `user` — a personal key. `referenceId` is the owning user, and the key reaches only what
 *   that person can reach right now.
 * - `workspace` — a workspace key. `referenceId` is the workspace, and the key outlives the
 *   person who created it.
 *
 * `referenceId` is therefore polymorphic and carries no foreign key: a workspace key is
 * removed by `deleteWorkspaceApiKeys` when its workspace goes, and a personal key stops
 * working the moment its owner loses membership, because access is re-resolved per request.
 *
 * Only a hash of the secret is stored in `key`. What a key may do lives in `permissions` as
 * `{"scopes": [...], "workspaces": [...]}`, which is the plugin's own per-key storage slot and
 * comes back from `verifyApiKey` in the same round trip.
 */
export const apikey = sqliteTable(
  'apikey',
  {
    id: text('id').primaryKey(),
    /** `user` or `workspace`; see the module comment. */
    configId: text('config_id').notNull().default('default'),
    name: text('name'),
    /** Leading characters of the secret, safe to display. */
    start: text('start'),
    /** Owning user id or workspace id, depending on `configId`. No foreign key on purpose. */
    referenceId: text('reference_id').notNull(),
    prefix: text('prefix'),
    key: text('key').notNull(),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: integer('last_refill_at', { mode: 'timestamp_ms' }),
    enabled: integer('enabled', { mode: 'boolean' }).default(true),
    rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' }).default(true),
    rateLimitTimeWindow: integer('rate_limit_time_window'),
    rateLimitMax: integer('rate_limit_max'),
    requestCount: integer('request_count').default(0),
    remaining: integer('remaining'),
    lastRequest: integer('last_request', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    /** `{"scopes": [...], "workspaces": [...]}`. See `#/server/auth/api-keys`. */
    permissions: text('permissions'),
    metadata: text('metadata'),
  },
  (table) => [
    index('apikey_key_idx').on(table.key),
    index('apikey_reference_idx').on(table.referenceId),
    index('apikey_config_idx').on(table.configId),
  ],
)
