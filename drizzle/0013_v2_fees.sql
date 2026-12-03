CREATE TABLE "fee_concession_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"default_value" integer NOT NULL,
	"max_value" integer NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "fee_concession_types_kind" CHECK ("fee_concession_types"."kind" in ('percent', 'flat')),
	CONSTRAINT "fee_concession_types_values" CHECK ("fee_concession_types"."default_value" >= 0 and "fee_concession_types"."default_value" <= "fee_concession_types"."max_value")
);
--> statement-breakpoint
CREATE TABLE "fee_defaults" (
	"id" text PRIMARY KEY DEFAULT 'zinny' NOT NULL,
	"reminders" jsonb NOT NULL,
	"late_fees" jsonb NOT NULL,
	"limits" jsonb NOT NULL,
	"institutes_may" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "fee_defaults_one_row" CHECK ("fee_defaults"."id" = 'zinny')
);
--> statement-breakpoint
CREATE TABLE "fee_institute_rules" (
	"university_id" uuid PRIMARY KEY NOT NULL,
	"reminders" jsonb,
	"late_fees" jsonb,
	"limits" jsonb,
	"set_by_zinny" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "fee_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"parts" jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "pay_fee_concessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"type_id" uuid,
	"type_name" text NOT NULL,
	"kind" text NOT NULL,
	"value" integer NOT NULL,
	"amount_paise" integer NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_fee_concessions_kind" CHECK ("pay_fee_concessions"."kind" in ('percent', 'flat')),
	CONSTRAINT "pay_fee_concessions_amount" CHECK ("pay_fee_concessions"."amount_paise" > 0 and "pay_fee_concessions"."value" > 0)
);
--> statement-breakpoint
CREATE TABLE "pay_fee_dues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"enrolment_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"plan_id" uuid,
	"position" integer NOT NULL,
	"of_count" integer NOT NULL,
	"amount_paise" integer NOT NULL,
	"gst_rate_bp" integer DEFAULT 0 NOT NULL,
	"concession_paise" integer DEFAULT 0 NOT NULL,
	"late_fee_paise" integer DEFAULT 0 NOT NULL,
	"due_on" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"paid_on" date,
	"invoice_id" uuid,
	"waived_reason" text,
	"waived_by" uuid,
	"waived_at" timestamp with time zone,
	"reminders_after" integer DEFAULT 0 NOT NULL,
	"last_reminded_on" date,
	"late_fees_charged" integer DEFAULT 0 NOT NULL,
	"last_late_fee_on" date,
	"late_fee_waived_at" timestamp with time zone,
	"late_fee_waived_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_fee_dues_amount" CHECK ("pay_fee_dues"."amount_paise" > 0),
	CONSTRAINT "pay_fee_dues_concession" CHECK ("pay_fee_dues"."concession_paise" >= 0 and "pay_fee_dues"."concession_paise" <= "pay_fee_dues"."amount_paise"),
	CONSTRAINT "pay_fee_dues_late_fee" CHECK ("pay_fee_dues"."late_fee_paise" >= 0),
	CONSTRAINT "pay_fee_dues_position" CHECK ("pay_fee_dues"."position" >= 1 and "pay_fee_dues"."position" <= "pay_fee_dues"."of_count"),
	CONSTRAINT "pay_fee_dues_status" CHECK ("pay_fee_dues"."status" in ('open', 'paid', 'waived')),
	CONSTRAINT "pay_fee_dues_paid" CHECK (("pay_fee_dues"."status" = 'paid') = ("pay_fee_dues"."paid_on" is not null)),
	CONSTRAINT "pay_fee_dues_waived" CHECK (("pay_fee_dues"."status" = 'waived') = ("pay_fee_dues"."waived_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "pay_fee_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"batch_id" uuid,
	"fee_paise" integer NOT NULL,
	"gst_rate_bp" integer DEFAULT 0 NOT NULL,
	"schedule" text NOT NULL,
	"instalments" jsonb NOT NULL,
	"template_name" text,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pay_fee_plans_fee" CHECK ("pay_fee_plans"."fee_paise" > 0),
	CONSTRAINT "pay_fee_plans_gst" CHECK ("pay_fee_plans"."gst_rate_bp" between 0 and 2800),
	CONSTRAINT "pay_fee_plans_schedule" CHECK ("pay_fee_plans"."schedule" in ('after_seat', 'dates'))
);
--> statement-breakpoint
ALTER TABLE "fee_concession_types" ADD CONSTRAINT "fee_concession_types_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_defaults" ADD CONSTRAINT "fee_defaults_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_institute_rules" ADD CONSTRAINT "fee_institute_rules_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_institute_rules" ADD CONSTRAINT "fee_institute_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fee_templates" ADD CONSTRAINT "fee_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_concessions" ADD CONSTRAINT "pay_fee_concessions_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_concessions" ADD CONSTRAINT "pay_fee_concessions_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_concessions" ADD CONSTRAINT "pay_fee_concessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_concessions" ADD CONSTRAINT "pay_fee_concessions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_enrolment_id_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_plan_id_pay_fee_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."pay_fee_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_invoice_id_pay_manual_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."pay_manual_invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_waived_by_users_id_fk" FOREIGN KEY ("waived_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_dues" ADD CONSTRAINT "pay_fee_dues_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_plans" ADD CONSTRAINT "pay_fee_plans_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_plans" ADD CONSTRAINT "pay_fee_plans_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_plans" ADD CONSTRAINT "pay_fee_plans_batch_id_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_plans" ADD CONSTRAINT "pay_fee_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pay_fee_plans" ADD CONSTRAINT "pay_fee_plans_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fee_concession_types_live_name_uq" ON "fee_concession_types" USING btree (lower("name")) WHERE "fee_concession_types"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "fee_templates_live_name_uq" ON "fee_templates" USING btree (lower("name")) WHERE "fee_templates"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "pay_fee_concessions_enrolment_idx" ON "pay_fee_concessions" USING btree ("enrolment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pay_fee_dues_enrolment_uq" ON "pay_fee_dues" USING btree ("enrolment_id","position");--> statement-breakpoint
CREATE INDEX "pay_fee_dues_list_idx" ON "pay_fee_dues" USING btree ("university_id","status","due_on");--> statement-breakpoint
CREATE INDEX "pay_fee_dues_user_idx" ON "pay_fee_dues" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pay_fee_plans_course_uq" ON "pay_fee_plans" USING btree ("course_id") WHERE "pay_fee_plans"."batch_id" is null and "pay_fee_plans"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "pay_fee_plans_batch_uq" ON "pay_fee_plans" USING btree ("batch_id") WHERE "pay_fee_plans"."batch_id" is not null and "pay_fee_plans"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "pay_fee_plans_uni_idx" ON "pay_fee_plans" USING btree ("university_id");