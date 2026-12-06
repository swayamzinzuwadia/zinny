/**
 * marketplace tables. Prefix: mkt_. drizzle.config.ts picks this file up automatically.
 * Money is integer paise.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { batches, courses, orders, universities, users } from "@/db/schema";
import { contentLessons } from "@/modules/content-progress/schema";

/** "batch" is a seat in one of the institute's real, live batches; the other three are recorded. */
export type ListingKind = "course" | "lecture" | "combo" | "batch";
export type RecordedKind = Exclude<ListingKind, "batch">;
/** "removed" keeps the row for the people who bought through it; it is never shown or sold again. */
export type ListingStatus = "live" | "paused" | "removed";

/**
 * People who signed up on their own, for the marketplace. They belong to no institute, so
 * this table has no university_id and only the system connection can read it (policies.sql).
 */
export const mktLearners = pgTable("mkt_learners", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One thing an institute sells. Recorded (course, lecture, combo): buyers get `course` in its
 * hidden recorded `batch`; a lecture is a one-lesson course of its own (see listings.ts), so
 * progress, invoices and refunds work the same for all three. Live (batch): buyers get a normal
 * seat in `batch`, one of the institute's real batches, within its seat limit.
 */
export const mktListings = pgTable(
  "mkt_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ListingKind>().notNull(),
    /** The lesson a lecture was listed from, so it isn't offered for listing twice. */
    sourceLessonId: uuid("source_lesson_id").references(() => contentLessons.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** Before GST. Separate from the course price, which institute students pay. */
    pricePaise: integer("price_paise").notNull(),
    /** Before GST. The usual price, shown struck through next to `pricePaise`. */
    compareAtPaise: integer("compare_at_paise"),
    /** Live batches only: whether people may still buy a seat after the batch has started. */
    lateJoin: boolean("late_join").notNull().default(false),
    status: text("status").$type<ListingStatus>().notNull().default("live"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One listing per batch: a recorded course has one hidden batch, and each live batch is listed once.
    // A course can so have its recordings and several live batches on sale. Removed listings don't count.
    uniqueIndex("mkt_listings_batch_uq").on(t.batchId).where(sql`${t.status} <> 'removed'`),
    index("mkt_listings_course_idx").on(t.courseId),
    index("mkt_listings_status_idx").on(t.status, t.createdAt),
    index("mkt_listings_university_idx").on(t.universityId, t.status),
    // Renamed when "batch" and "removed" were added: drizzle-kit push leaves a check alone when only its text changes.
    check("mkt_listing_kinds", sql`${t.kind} in ('course', 'lecture', 'combo', 'batch')`),
    check("mkt_listing_statuses", sql`${t.status} in ('live', 'paused', 'removed')`),
    check("mkt_listing_price", sql`${t.pricePaise} > 0`),
    check("mkt_listing_compare_at", sql`${t.compareAtPaise} is null or ${t.compareAtPaise} > ${t.pricePaise}`),
  ],
);

/** The courses a combo was made from, in order. The combo's own course holds copies of their lessons. */
export const mktComboCourses = pgTable(
  "mkt_combo_courses",
  {
    listingId: uuid("listing_id")
      .notNull()
      .references(() => mktListings.id, { onDelete: "cascade" }),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.listingId, t.courseId] })],
);

export type CodeKind = "percent" | "amount";
export type CodeStatus = "active" | "paused";

/**
 * A discount code an institute hands out. `value` is a percentage (1 to 90) or paise off the
 * price before GST. No `listingId` means it works on everything the institute sells.
 * Dates are YYYY-MM-DD in the institute's time zone, both ends included.
 */
export const mktCodes = pgTable(
  "mkt_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    kind: text("kind").$type<CodeKind>().notNull(),
    value: integer("value").notNull(),
    listingId: uuid("listing_id").references(() => mktListings.id, { onDelete: "cascade" }),
    startsOn: text("starts_on"),
    endsOn: text("ends_on"),
    maxUses: integer("max_uses"),
    status: text("status").$type<CodeStatus>().notNull().default("active"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mkt_codes_code_uq").on(t.universityId, t.code),
    check("mkt_code_kind", sql`${t.kind} in ('percent', 'amount')`),
    check("mkt_code_status", sql`${t.status} in ('active', 'paused')`),
    check("mkt_code_value", sql`${t.value} > 0 and (${t.kind} <> 'percent' or ${t.value} <= 90)`),
    check("mkt_code_uses", sql`${t.maxUses} is null or ${t.maxUses} > 0`),
  ],
);

/** A code used on an order. It counts towards the code's limit while the order is pending or paid. */
export const mktRedemptions = pgTable(
  "mkt_redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    codeId: uuid("code_id")
      .notNull()
      .references(() => mktCodes.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    discountPaise: integer("discount_paise").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mkt_redemptions_order_uq").on(t.orderId), index("mkt_redemptions_code_idx").on(t.codeId)],
);

/**
 * An order for a seat in a live batch that was bought through the marketplace. A real batch
 * also holds the institute's own students, so this is what tells a marketplace seat apart:
 * for the buyer's library, the seats-sold count and what a full refund ends.
 */
export const mktSeatSales = pgTable(
  "mkt_seat_sales",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => mktListings.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mkt_seat_sales_order_uq").on(t.orderId), index("mkt_seat_sales_listing_idx").on(t.listingId)],
);

/** A learner's cart: listings they mean to buy together. Spans institutes, so only the system connection reads it. */
export const mktCartItems = pgTable(
  "mkt_cart_items",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => mktListings.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.listingId] })],
);

/* ───────────────────────────── Selling: the application (admin redesign, part 1) ───────────────────────────── */

/** What the institute will sell: recordings, seats in live batches, or both. */
export type SellsWhat = "recorded" | "live" | "both";
/** "submitted" while Zinny decides; then "approved" or "declined", or "withdrawn" by the institute. */
export type SellerApplicationStatus = "submitted" | "withdrawn" | "approved" | "declined";

/**
 * An institute's application to sell on the marketplace: its storefront name, what it will
 * sell and who Zinny can contact. The latest row holds its current answers; older ones stay for
 * the history. At most one waits for Zinny at a time. Zinny's decision itself is core's
 * (seller_access), and the history of decisions is the institute's audit log.
 */
export const mktSellerApplications = pgTable(
  "mkt_seller_applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    submittedBy: uuid("submitted_by").references(() => users.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    storefrontName: text("storefront_name").notNull(),
    about: text("about").notNull(),
    sells: text("sells").$type<SellsWhat>().notNull(),
    subjects: text("subjects").array().notNull().default(sql`'{}'::text[]`),
    contactName: text("contact_name").notNull(),
    contactPhone: text("contact_phone").notNull(),
    contactEmail: text("contact_email").notNull(),
    /** The version of the Zinny seller terms the institute agreed to. */
    termsVersion: text("terms_version").notNull(),
    status: text("status").$type<SellerApplicationStatus>().notNull().default("submitted"),
    /** When the answers last changed (Edit application). */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("mkt_seller_app_storefront", sql`char_length(${t.storefrontName}) between 3 and 60`),
    check("mkt_seller_app_about", sql`char_length(${t.about}) between 120 and 600`),
    check("mkt_seller_app_sells", sql`${t.sells} in ('recorded', 'live', 'both')`),
    check("mkt_seller_app_status", sql`${t.status} in ('submitted', 'withdrawn', 'approved', 'declined')`),
    index("mkt_seller_apps_uni_idx").on(t.universityId, t.submittedAt),
    uniqueIndex("mkt_seller_apps_one_waiting").on(t.universityId).where(sql`${t.status} = 'submitted'`),
  ],
);

/* ───────────────────────────── The Marketplace area (admin redesign, part 7) ───────────────────────────── */

/**
 * How the institute appears on the marketplace: its storefront's name, the words about it and
 * its logo. Buyer pages read it first, then the website profile, as before. Made from the
 * application's name and about the first time Zinny approves the institute (events.ts); no
 * row means the website profile and the defaults ("Show my recordings on my website" on).
 */
export const mktStorefronts = pgTable(
  "mkt_storefronts",
  {
    universityId: uuid("university_id")
      .primaryKey()
      .references(() => universities.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    about: text("about").notNull(),
    /** An uploaded image's storage key (PNG or JPEG), or none: the website's logo shows instead. */
    logoKey: text("logo_key"),
    /** The institute's own website shows its recordings from the marketplace (its shelf) while this is on. */
    showRecordingsOnWebsite: boolean("show_recordings_on_website").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    check("mkt_storefront_name", sql`char_length(${t.name}) between 3 and 60`),
    check("mkt_storefront_about", sql`char_length(${t.about}) between 120 and 600`),
  ],
);

/**
 * Money sent back on a marketplace order, one row per order: what was refunded in all and its
 * part before GST, so net sales before GST are exact without reading the payments module's
 * refunds. `base_paise` is the amount × the order's base ÷ its total, rounded down. Written by
 * the payment.refunded handler (events.ts); src/db/backfill.sql fills in orders refunded before.
 */
export const mktRefunds = pgTable(
  "mkt_refunds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    universityId: uuid("university_id")
      .notNull()
      .references(() => universities.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => mktListings.id, { onDelete: "cascade" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** Every processed refund on the order so far, including GST. */
    amountPaise: integer("amount_paise").notNull(),
    /** Of that, the part before GST. */
    basePaise: integer("base_paise").notNull(),
    /** When the latest of those refunds was processed. */
    refundedAt: timestamp("refunded_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex("mkt_refunds_order_uq").on(t.orderId),
    index("mkt_refunds_uni_at_idx").on(t.universityId, t.refundedAt),
    index("mkt_refunds_listing_idx").on(t.listingId),
    check("mkt_refund_amounts", sql`${t.amountPaise} > 0 and ${t.basePaise} >= 0 and ${t.basePaise} <= ${t.amountPaise}`),
  ],
);
