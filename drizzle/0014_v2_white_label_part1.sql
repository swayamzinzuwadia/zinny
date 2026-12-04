CREATE TYPE "public"."tenant_domain_kind" AS ENUM('fallback', 'custom');--> statement-breakpoint
CREATE TYPE "public"."tenant_domain_purpose" AS ENUM('app', 'site', 'both');--> statement-breakpoint
CREATE TYPE "public"."tenant_domain_status" AS ENUM('pending', 'verifying', 'active', 'redirect', 'failed', 'removed');--> statement-breakpoint
CREATE TYPE "public"."university_mode" AS ENUM('shared', 'direct', 'white_label', 'marketplace_only');--> statement-breakpoint
CREATE TABLE "tenant_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"university_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"purpose" "tenant_domain_purpose" NOT NULL,
	"kind" "tenant_domain_kind" NOT NULL,
	"status" "tenant_domain_status" DEFAULT 'pending' NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"redirect_to_id" uuid,
	"verify_token" text,
	"provider" text,
	"provider_state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_error" text,
	"verified_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "tenant_domains_hostname_shape" CHECK ("tenant_domains"."hostname" ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$' and char_length("tenant_domains"."hostname") <= 253),
	CONSTRAINT "tenant_domains_redirect_target" CHECK (("tenant_domains"."status" = 'redirect') = ("tenant_domains"."redirect_to_id" is not null)),
	CONSTRAINT "tenant_domains_primary_active" CHECK (not "tenant_domains"."is_primary" or "tenant_domains"."status" = 'active')
);
--> statement-breakpoint
ALTER TABLE "universities" ADD COLUMN "mode" "university_mode" DEFAULT 'shared' NOT NULL;--> statement-breakpoint
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_redirect_to_id_tenant_domains_id_fk" FOREIGN KEY ("redirect_to_id") REFERENCES "public"."tenant_domains"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_domains" ADD CONSTRAINT "tenant_domains_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenant_domains_uni_idx" ON "tenant_domains" USING btree ("university_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_domains_claimed_host_uq" ON "tenant_domains" USING btree ("hostname") WHERE "tenant_domains"."status" in ('verifying', 'active', 'redirect');--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_domains_primary_app_uq" ON "tenant_domains" USING btree ("university_id") WHERE "tenant_domains"."is_primary" and "tenant_domains"."purpose" in ('app', 'both');--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_domains_primary_site_uq" ON "tenant_domains" USING btree ("university_id") WHERE "tenant_domains"."is_primary" and "tenant_domains"."purpose" in ('site', 'both');--> statement-breakpoint
CREATE UNIQUE INDEX "tenant_domains_fallback_uq" ON "tenant_domains" USING btree ("university_id") WHERE "tenant_domains"."kind" = 'fallback' and "tenant_domains"."status" <> 'removed';