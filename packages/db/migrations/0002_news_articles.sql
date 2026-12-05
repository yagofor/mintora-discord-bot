ALTER TABLE "news" ADD COLUMN "importance" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "news" ADD COLUMN "data" jsonb DEFAULT '{}'::jsonb NOT NULL;