CREATE TYPE "public"."seller_state" AS ENUM('off', 'applied', 'approved', 'paused', 'declined');--> statement-breakpoint
CREATE TABLE "seller_access" (
	"university_id" uuid PRIMARY KEY NOT NULL,
	"state" "seller_state" DEFAULT 'off' NOT NULL,
	"note" text,
	"review" text DEFAULT 'first' NOT NULL,
	"live_allowed" boolean DEFAULT true NOT NULL,
	"may_reapply" boolean DEFAULT true NOT NULL,
	"changed_at" timestamp with time zone,
	"changed_by" uuid,
	CONSTRAINT "seller_access_review" CHECK ("seller_access"."review" in ('first', 'every', 'none'))
);
--> statement-breakpoint
CREATE TABLE "mkt_seller_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"storefront_name" text NOT NULL,
	"about" text NOT NULL,
	"sells" text NOT NULL,
	"subjects" text[] DEFAULT '{}'::text[] NOT NULL,
	"contact_name" text NOT NULL,
	"contact_phone" text NOT NULL,
	"contact_email" text NOT NULL,
	"terms_version" text NOT NULL,
	"status" text DEFAULT 'submitted' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mkt_seller_app_storefront" CHECK (char_length("mkt_seller_applications"."storefront_name") between 3 and 60),
	CONSTRAINT "mkt_seller_app_about" CHECK (char_length("mkt_seller_applications"."about") between 120 and 600),
	CONSTRAINT "mkt_seller_app_sells" CHECK ("mkt_seller_applications"."sells" in ('recorded', 'live', 'both')),
	CONSTRAINT "mkt_seller_app_status" CHECK ("mkt_seller_applications"."status" in ('submitted', 'withdrawn', 'approved', 'declined'))
);
--> statement-breakpoint
ALTER TABLE "seller_access" ADD CONSTRAINT "seller_access_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seller_access" ADD CONSTRAINT "seller_access_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mkt_seller_applications" ADD CONSTRAINT "mkt_seller_applications_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mkt_seller_applications" ADD CONSTRAINT "mkt_seller_applications_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "seller_access_state_idx" ON "seller_access" USING btree ("state");--> statement-breakpoint
CREATE INDEX "mkt_seller_apps_uni_idx" ON "mkt_seller_applications" USING btree ("university_id","submitted_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mkt_seller_apps_one_waiting" ON "mkt_seller_applications" USING btree ("university_id") WHERE "mkt_seller_applications"."status" = 'submitted';