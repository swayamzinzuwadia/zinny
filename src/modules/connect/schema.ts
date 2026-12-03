/**
 * connect tables: the website connection (v2 first release, step 2). Prefix: conn_.
 * drizzle.config.ts picks this file up automatically.
 *
 *  - `conn_courses`: one row per course the institute's website has sold, made the first
 *    time an order names it, with the choice of where its students go.
 *  - `conn_orders`: each order as the website sent it, tied to its website course. It points
 *    at the Zinny order once there is one. A Zinny order must name a Zinny course, so an
 *    order for a website course that isn't matched to a batch yet waits here, and becomes a
 *    Zinny order the moment staff choose its batch.
 *  - `conn_events`: one row per thing that arrived, as a sentence ready to show. No personal
 *    details are kept here: the sentence names the student as "{student}", filled in from the
 *    student record when it is shown, and the payload is masked.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { batches, orders, students, universities } from "@/db/schema";

const id = () => uuid("id").primaryKey().defaultRandom();
const universityId = () =>
  uuid("university_id")
    .notNull()
    .references(() => universities.id, { onDelete: "cascade" });
const ts = (name: string) => timestamp(name, { withTimezone: true });

export const connCourses = pgTable(
  "conn_courses",
  {
    id: id(),
    universityId: universityId(),
    /** The website's own ID for the course (a product ID). */
    externalId: text("external_id").notNull(),
    /** The website's name for it, as last sent. */
    name: text("name").notNull(),
    /** "Put in this batch". Empty with `decided_at` set means "Ask me each time"; empty without it, nobody has chosen yet. */
    batchId: uuid("batch_id").references(() => batches.id, { onDelete: "set null" }),
    decidedAt: ts("decided_at"),
    /** The batch staff last placed a student of this course in: the next suggestion in Arrivals. */
    lastBatchId: uuid("last_batch_id").references(() => batches.id, { onDelete: "set null" }),
    orderCount: integer("order_count").notNull().default(0),
    firstOrderAt: ts("first_order_at"),
    lastOrderAt: ts("last_order_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("conn_courses_external_uq").on(t.universityId, t.externalId), check("conn_courses_count", sql`${t.orderCount} >= 0`)],
);

export const connOrders = pgTable(
  "conn_orders",
  {
    id: id(),
    universityId: universityId(),
    /** The website's own order ID. */
    externalRef: text("external_ref").notNull(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => students.id, { onDelete: "cascade" }),
    connCourseId: uuid("conn_course_id")
      .notNull()
      .references(() => connCourses.id, { onDelete: "cascade" }),
    /** Integer paise, as the website sent them. */
    basePaise: integer("base_paise").notNull(),
    gstPaise: integer("gst_paise").notNull(),
    totalPaise: integer("total_paise").notNull(),
    paidAt: ts("paid_at").notNull(),
    paymentRef: text("payment_ref"),
    /** The Zinny order. Empty while the website course has no Zinny course to record it against. */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conn_orders_external_uq").on(t.universityId, t.externalRef),
    uniqueIndex("conn_orders_order_uq").on(t.orderId).where(sql`${t.orderId} is not null`),
    check("conn_orders_total", sql`${t.totalPaise} = ${t.basePaise} + ${t.gstPaise}`),
    index("conn_orders_course_idx").on(t.connCourseId),
    index("conn_orders_student_idx").on(t.studentId),
    // Arrivals reads the ones still held here.
    index("conn_orders_held_idx").on(t.universityId).where(sql`${t.orderId} is null`),
  ],
);

export const connEventKind = pgEnum("conn_event_kind", ["student", "order", "link"]);

export const connEvents = pgTable(
  "conn_events",
  {
    id: id(),
    universityId: universityId(),
    kind: connEventKind("kind").notNull(),
    /** Whether the call worked. A refused call is kept too, so the settings page can say what failed. */
    ok: boolean("ok").notNull(),
    /** A sentence a person could say. "{student}" stands for the student's name. */
    sentence: text("sentence").notNull(),
    studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
    /** What was sent, with personal details masked. */
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("conn_events_uni_time_idx").on(t.universityId, t.createdAt)],
);
