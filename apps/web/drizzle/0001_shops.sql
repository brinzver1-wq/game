ALTER TABLE "product" ADD COLUMN "model_3d" text;--> statement-breakpoint
ALTER TABLE "retailer" ADD COLUMN "listed" boolean DEFAULT false NOT NULL;