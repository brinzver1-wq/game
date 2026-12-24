import type { AvatarLook } from '@bodyid/viewer/look-types';
import type { BodyInput, BodyShape, Category, Construction, Department, FabricName, Fit, FitPreference, GarmentLook, MeasuredValue, MeasureKey, Occasion, Season, SizeRow, Style } from '@bodyid/engine';
import { relations } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, real, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const created = () => at('created_at').notNull().defaultNow();
const updated = () => at('updated_at').notNull().defaultNow().$onUpdate(() => new Date());

// ------------------------------------------------------------------ accounts (tables required by Better Auth)
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: created(),
  updatedAt: updated(),
  /** Guests who explore the demo. They get a ready-made body and are deleted automatically. */
  isAnonymous: boolean('is_anonymous').notNull().default(false),
  /** We store the confirmation, not a date of birth. */
  adultConfirmedAt: at('adult_confirmed_at'),
  /** Set at sign-up when emails can be sent. Until the address is confirmed nothing else is stored, and after this time the account is removed. */
  confirmBy: at('confirm_by'),
  language: text('language').notNull().default('en'),
  stylePrefs: jsonb('style_prefs').$type<Style[]>().notNull().default([]),
  notifications: jsonb('notifications').$type<{ results: boolean; stores: boolean }>().notNull().default({ results: true, stores: false }),
});
export const session = pgTable('session', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  expiresAt: at('expires_at').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('session_user').on(t.userId)]);
export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('account_user').on(t.userId)]);
export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('verification_identifier').on(t.identifier)]);

/** One permission per purpose. The two `external-` ones each name one outside company, see `consents()`. */
export const CONSENTS = ['body-data', 'body-photos', 'external-scan', 'external-photo'] as const;
export type ConsentKind = (typeof CONSENTS)[number];
/** Append-only: every grant and every withdrawal is a new row. */
export const consent = pgTable('consent', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  kind: text('kind').$type<ConsentKind>().notNull(),
  granted: boolean('granted').notNull(),
  textVersion: text('text_version').notNull(),
  createdAt: created(),
}, (t) => [index('consent_user').on(t.userId, t.kind, t.createdAt)]);

// ------------------------------------------------------------------ body
export type BodyMethod = 'measurements' | 'photo-scan' | 'demo';
export const bodyProfile = pgTable('body_profile', {
  id: text('id').primaryKey(),
  /** One body per person. That is the product. */
  userId: text('user_id').notNull().unique().references(() => user.id, { onDelete: 'cascade' }),
  /** Goes up whenever the shape changes, so cached try-ons know when they are out of date. */
  version: integer('version').notNull().default(1),
  method: text('method').$type<BodyMethod>().notNull(),
  provider: text('provider').notNull(),
  input: jsonb('input').$type<BodyInput>().notNull(),
  shape: jsonb('shape').$type<BodyShape>().notNull(),
  measurements: jsonb('measurements').$type<Record<MeasureKey, MeasuredValue>>().notNull(),
  weightKg: real('weight_kg').notNull(),
  avatar: jsonb('avatar').$type<AvatarLook>().notNull(),
  fitPreference: text('fit_preference').$type<FitPreference>().notNull().default('as-designed'),
  usualSizes: jsonb('usual_sizes').$type<{ top?: string; bottom?: string; shoes?: string }>().notNull().default({}),
  approvedAt: at('approved_at').notNull().defaultNow(),
  createdAt: created(),
  updatedAt: updated(),
});
/** Photos for a body scan. Encrypted, deleted automatically. */
export const bodyScan = pgTable('body_scan', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  view: text('view').$type<'front' | 'right' | 'tryon'>().notNull(),
  storageKey: text('storage_key').notNull(),
  mime: text('mime').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: created(),
}, (t) => [uniqueIndex('body_scan_view').on(t.userId, t.view), index('body_scan_expiry').on(t.expiresAt)]);

// ------------------------------------------------------------------ retailers and catalogue
export const retailer = pgTable('retailer', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  tagline: text('tagline').notNull().default(''),
  website: text('website').notNull(),
  /** Origins that may start a try-on with this retailer's publishable key. */
  origins: jsonb('origins').$type<string[]>().notNull().default([]),
  publishableKey: text('publishable_key').notNull().unique(),
  secretHash: text('secret_hash').notNull().unique(),
  secretHint: text('secret_hint').notNull(),
  demo: boolean('demo').notNull().default(false),
  /** Set by the operator after checking a shop. Until then its products are only shown to people who came through its button. */
  listed: boolean('listed').notNull().default(false),
  accent: text('accent').notNull().default('#16181a'),
  createdAt: created(),
  updatedAt: updated(),
});
export const retailerMember = pgTable('retailer_member', {
  id: text('id').primaryKey(),
  retailerId: text('retailer_id').notNull().references(() => retailer.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  createdAt: created(),
}, (t) => [uniqueIndex('retailer_member_unique').on(t.retailerId, t.userId)]);

export interface ProductColour { name: string; hex: string; image?: string; look?: Partial<GarmentLook>; shoe?: { upper: string; sole?: string; laces?: string; leather?: boolean } }
export const product = pgTable('product', {
  id: text('id').primaryKey(),
  /** Empty for products a shopper added themselves. Those are only visible to that shopper. */
  retailerId: text('retailer_id').references(() => retailer.id, { onDelete: 'cascade' }),
  ownerId: text('owner_id').references(() => user.id, { onDelete: 'cascade' }),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  brand: text('brand').notNull(),
  category: text('category').$type<Category>().notNull(),
  description: text('description').notNull().default(''),
  url: text('url').notNull(),
  priceCents: integer('price_cents'),
  currency: text('currency').notNull().default('EUR'),
  images: jsonb('images').$type<string[]>().notNull().default([]),
  /** Address of the shop's own 3D file. Kept for a later version; today every garment is built from its size chart. */
  model3d: text('model_3d'),
  colours: jsonb('colours').$type<ProductColour[]>().notNull(),
  sizes: jsonb('sizes').$type<SizeRow[]>().notNull(),
  fit: text('fit').$type<Fit>().notNull().default('regular'),
  /** Empty when the shop does not say. Only used to choose outfit suggestions. */
  department: text('department').$type<Department>(),
  fabric: text('fabric').$type<FabricName>().notNull(),
  stretchPct: real('stretch_pct').notNull().default(2),
  construction: jsonb('construction').$type<Construction>().notNull().default({}),
  look: jsonb('look').$type<Omit<GarmentLook, 'colour'>>().notNull().default({}),
  styles: jsonb('styles').$type<Style[]>().notNull().default([]),
  seasons: jsonb('seasons').$type<Season[]>().notNull().default([]),
  formality: real('formality').notNull().default(2),
  active: boolean('active').notNull().default(true),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [uniqueIndex('product_external').on(t.retailerId, t.externalId), index('product_owner').on(t.ownerId), index('product_category').on(t.category, t.active)]);

/** One click on a "Try it on" button. The token in the link is random, single-use and stored only as a hash. */
export const handoff = pgTable('handoff', {
  id: text('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  retailerId: text('retailer_id').notNull().references(() => retailer.id, { onDelete: 'cascade' }),
  productId: text('product_id').notNull().references(() => product.id, { onDelete: 'cascade' }),
  colour: text('colour'),
  size: text('size'),
  returnUrl: text('return_url').notNull(),
  expiresAt: at('expires_at').notNull(),
  redeemedAt: at('redeemed_at'),
  completedAt: at('completed_at'),
  /** Set when the shopper goes back to the shop: a second single-use token that only unlocks the chosen size and colour. */
  returnHash: text('return_hash').unique(),
  returnColour: text('return_colour'),
  returnSize: text('return_size'),
  returnExpiresAt: at('return_expires_at'),
  returnedAt: at('returned_at'),
  createdAt: created(),
}, (t) => [index('handoff_expiry').on(t.expiresAt), index('handoff_retailer').on(t.retailerId, t.createdAt)]);

/** A retailer the shopper has used. Removing the row disconnects the store. */
export const connectedStore = pgTable('connected_store', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  retailerId: text('retailer_id').notNull().references(() => retailer.id, { onDelete: 'cascade' }),
  lastUsedAt: at('last_used_at').notNull().defaultNow(),
  createdAt: created(),
}, (t) => [uniqueIndex('connected_store_unique').on(t.userId, t.retailerId)]);

// ------------------------------------------------------------------ try-on
export type ItemSource = 'selected' | 'suggested' | 'owned';
export interface LookItem { productId: string; colour: string; size: string | null; source: ItemSource; tucked?: boolean }

export const tryOnSession = pgTable('try_on_session', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  productId: text('product_id').notNull().references(() => product.id, { onDelete: 'cascade' }),
  retailerId: text('retailer_id').references(() => retailer.id, { onDelete: 'set null' }),
  handoffId: text('handoff_id').references(() => handoff.id, { onDelete: 'set null' }),
  /** Address of the original product page, for "Back to store". */
  returnUrl: text('return_url').notNull(),
  items: jsonb('items').$type<LookItem[]>().notNull(),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('session_user_recent').on(t.userId, t.updatedAt)]);

export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';
export const tryOnJob = pgTable('try_on_job', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  sessionId: text('session_id').references(() => tryOnSession.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  kind: text('kind').$type<'3d' | 'photo'>().notNull(),
  /** True when no real model or simulation ran. Always shown to the shopper. */
  demo: boolean('demo').notNull().default(false),
  /** Same body version + same garments = same key, so repeats are free. */
  cacheKey: text('cache_key').notNull(),
  items: jsonb('items').$type<LookItem[]>().notNull(),
  status: text('status').$type<JobStatus>().notNull().default('queued'),
  progress: real('progress').notNull().default(0),
  externalId: text('external_id'),
  resultKey: text('result_key'),
  resultMime: text('result_mime'),
  error: text('error'),
  ms: integer('ms'),
  createdAt: created(),
  updatedAt: updated(),
}, (t) => [index('job_cache').on(t.userId, t.cacheKey, t.status), index('job_session').on(t.sessionId)]);

export interface RecommendedPick { slot: string; productId: string; colour: string; reason: string }
export const outfitRecommendation = pgTable('outfit_recommendation', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  sessionId: text('session_id').notNull().references(() => tryOnSession.id, { onDelete: 'cascade' }),
  preset: text('preset').$type<Style | null>(),
  occasion: text('occasion').$type<Occasion | null>(),
  summary: text('summary').notNull(),
  picks: jsonb('picks').$type<RecommendedPick[]>().notNull(),
  engine: text('engine').notNull(),
  createdAt: created(),
}, (t) => [index('recommendation_session').on(t.sessionId, t.createdAt)]);

export const savedOutfit = pgTable('saved_outfit', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  sessionId: text('session_id').references(() => tryOnSession.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  items: jsonb('items').$type<LookItem[]>().notNull(),
  bodyVersion: integer('body_version').notNull(),
  jobId: text('job_id').references(() => tryOnJob.id, { onDelete: 'set null' }),
  thumbKey: text('thumb_key'),
  returnUrl: text('return_url'),
  createdAt: created(),
}, (t) => [index('outfit_user').on(t.userId, t.createdAt)]);

export const wardrobeItem = pgTable('wardrobe_item', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  productId: text('product_id').notNull().references(() => product.id, { onDelete: 'cascade' }),
  colour: text('colour').notNull(),
  size: text('size'),
  createdAt: created(),
}, (t) => [uniqueIndex('wardrobe_unique').on(t.userId, t.productId, t.colour)]);

export const EVENTS = ['button_view', 'button_click', 'tryon_opened', 'tryon_completed', 'outfit_saved', 'returned_to_store'] as const;
export type EventType = (typeof EVENTS)[number];
/** Retailer analytics. Deliberately has no user id, body data or IP address. */
export const event = pgTable('event', {
  id: text('id').primaryKey(),
  retailerId: text('retailer_id').notNull().references(() => retailer.id, { onDelete: 'cascade' }),
  type: text('type').$type<EventType>().notNull(),
  productId: text('product_id').references(() => product.id, { onDelete: 'set null' }),
  /** Links the steps of one visit without identifying the person. */
  handoffId: text('handoff_id'),
  createdAt: created(),
}, (t) => [index('event_retailer').on(t.retailerId, t.createdAt)]);

/** Emails that would have been sent. Only used while no mail provider is configured. */
export const devMail = pgTable('dev_mail', {
  id: text('id').primaryKey(), to: text('to').notNull(), subject: text('subject').notNull(), text: text('text').notNull(), createdAt: created(),
});

export const productRelations = relations(product, ({ one }) => ({ retailer: one(retailer, { fields: [product.retailerId], references: [retailer.id] }) }));
export const sessionRelations = relations(tryOnSession, ({ one }) => ({ product: one(product, { fields: [tryOnSession.productId], references: [product.id] }), retailer: one(retailer, { fields: [tryOnSession.retailerId], references: [retailer.id] }) }));
