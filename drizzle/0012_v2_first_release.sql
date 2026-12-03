CREATE TYPE "public"."api_key_mode" AS ENUM('live', 'test');--> statement-breakpoint
CREATE TYPE "public"."order_channel" AS ENUM('portal', 'desk', 'marketplace', 'website');--> statement-breakpoint
CREATE TYPE "public"."student_source" AS ENUM('website', 'staff', 'import', 'joining_code', 'marketplace');--> statement-breakpoint
CREATE TYPE "public"."student_status" AS ENUM('active', 'left', 'alumni');--> statement-breakpoint
CREATE TYPE "public"."conn_event_kind" AS ENUM('student', 'order', 'link');--> statement-breakpoint
CREATE TABLE "api_idempotency" (
	"university_id" uuid NOT NULL,
	"api_key_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"claim_id" text NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_idempotency_api_key_id_idempotency_key_pk" PRIMARY KEY("api_key_id","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mode" "api_key_mode" NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "sign_in_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"emailed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sign_in_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "student_no_counters" (
	"university_id" uuid NOT NULL,
	"year" text NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "student_no_counters_university_id_year_pk" PRIMARY KEY("university_id","year")
);
--> statement-breakpoint
CREATE TABLE "students" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"student_no" text NOT NULL,
	"display_name" text NOT NULL,
	"contact_email" text,
	"contact_phone" text,
	"source" "student_source" NOT NULL,
	"source_ref" text,
	"status" "student_status" DEFAULT 'active' NOT NULL,
	"guardian_name" text,
	"guardian_phone" text,
	"school" text,
	"city" text,
	"extra" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"website_sign_in" boolean DEFAULT false NOT NULL,
	"welcomed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conn_courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"batch_id" uuid,
	"decided_at" timestamp with time zone,
	"last_batch_id" uuid,
	"order_count" integer DEFAULT 0 NOT NULL,
	"first_order_at" timestamp with time zone,
	"last_order_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conn_courses_count" CHECK ("conn_courses"."order_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "conn_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"kind" "conn_event_kind" NOT NULL,
	"ok" boolean NOT NULL,
	"sentence" text NOT NULL,
	"student_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "conn_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"external_ref" text NOT NULL,
	"student_id" uuid NOT NULL,
	"conn_course_id" uuid NOT NULL,
	"base_paise" integer NOT NULL,
	"gst_paise" integer NOT NULL,
	"total_paise" integer NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	"payment_ref" text,
	"order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conn_orders_total" CHECK ("conn_orders"."total_paise" = "conn_orders"."base_paise" + "conn_orders"."gst_paise")
);
--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "batch_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "channel" "order_channel" DEFAULT 'portal' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "waiting_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "waiting_note" text;--> statement-breakpoint
ALTER TABLE "universities" ADD COLUMN "student_no_prefix" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone_bound_university_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone_bound_by" text;--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_idempotency" ADD CONSTRAINT "api_idempotency_api_key_id_api_keys_id_fk" FOREIGN KEY ("api_key_id") REFERENCES "public"."api_keys"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_links" ADD CONSTRAINT "sign_in_links_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_links" ADD CONSTRAINT "sign_in_links_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sign_in_links" ADD CONSTRAINT "sign_in_links_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_no_counters" ADD CONSTRAINT "student_no_counters_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "students" ADD CONSTRAINT "students_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_courses" ADD CONSTRAINT "conn_courses_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_courses" ADD CONSTRAINT "conn_courses_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_courses" ADD CONSTRAINT "conn_courses_last_batch_id_batches_id_fk" FOREIGN KEY ("last_batch_id") REFERENCES "public"."batches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_events" ADD CONSTRAINT "conn_events_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_events" ADD CONSTRAINT "conn_events_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_orders" ADD CONSTRAINT "conn_orders_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_orders" ADD CONSTRAINT "conn_orders_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_orders" ADD CONSTRAINT "conn_orders_conn_course_id_conn_courses_id_fk" FOREIGN KEY ("conn_course_id") REFERENCES "public"."conn_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conn_orders" ADD CONSTRAINT "conn_orders_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_idempotency_uni_created_idx" ON "api_idempotency" USING btree ("university_id","created_at");--> statement-breakpoint
CREATE INDEX "api_keys_uni_idx" ON "api_keys" USING btree ("university_id");--> statement-breakpoint
CREATE INDEX "sign_in_links_student_idx" ON "sign_in_links" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "sign_in_links_uni_created_idx" ON "sign_in_links" USING btree ("university_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "students_user_uq" ON "students" USING btree ("university_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "students_no_uq" ON "students" USING btree ("university_id","student_no");--> statement-breakpoint
CREATE UNIQUE INDEX "students_source_ref_uq" ON "students" USING btree ("university_id","source_ref") WHERE "students"."source_ref" is not null;--> statement-breakpoint
CREATE INDEX "students_uni_status_idx" ON "students" USING btree ("university_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "conn_courses_external_uq" ON "conn_courses" USING btree ("university_id","external_id");--> statement-breakpoint
CREATE INDEX "conn_events_uni_time_idx" ON "conn_events" USING btree ("university_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "conn_orders_external_uq" ON "conn_orders" USING btree ("university_id","external_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "conn_orders_order_uq" ON "conn_orders" USING btree ("order_id") WHERE "conn_orders"."order_id" is not null;--> statement-breakpoint
CREATE INDEX "conn_orders_course_idx" ON "conn_orders" USING btree ("conn_course_id");--> statement-breakpoint
CREATE INDEX "conn_orders_student_idx" ON "conn_orders" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "conn_orders_held_idx" ON "conn_orders" USING btree ("university_id") WHERE "conn_orders"."order_id" is null;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_bound_university_id_universities_id_fk" FOREIGN KEY ("phone_bound_university_id") REFERENCES "public"."universities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_log" USING btree ("university_id","entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_external_ref_uq" ON "orders" USING btree ("university_id","external_ref") WHERE "orders"."external_ref" is not null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "order_seat_has_batch" CHECK ("orders"."enrolment_id" is null or "orders"."batch_id" is not null);--> statement-breakpoint
ALTER TABLE "universities" ADD CONSTRAINT "student_no_prefix_shape" CHECK ("universities"."student_no_prefix" is null or "universities"."student_no_prefix" ~ '^[A-Z0-9]{1,6}$');--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_bound_by" CHECK ("users"."phone_bound_by" is null or "users"."phone_bound_by" in ('staff', 'website'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_bound_both" CHECK (("users"."phone_bound_university_id" is null) = ("users"."phone_bound_by" is null));