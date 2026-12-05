ALTER TABLE "econ_activity" DROP CONSTRAINT "econ_activity_bucket_sector_pk";--> statement-breakpoint
ALTER TABLE "econ_activity" ADD COLUMN "id" bigserial PRIMARY KEY NOT NULL;--> statement-breakpoint
CREATE INDEX "econ_activity_bucket_idx" ON "econ_activity" USING btree ("bucket","sector");