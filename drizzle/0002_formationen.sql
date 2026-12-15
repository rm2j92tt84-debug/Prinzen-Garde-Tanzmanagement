ALTER TABLE "assignments" ADD COLUMN "position" text;--> statement-breakpoint
ALTER TABLE "dancers" ADD COLUMN "korps" text;--> statement-breakpoint
ALTER TABLE "dancers" ADD COLUMN "dances_as" text;--> statement-breakpoint
ALTER TABLE "dancers" ADD COLUMN "tiefschritt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignment_position_unique" UNIQUE("parade_id","dance_id","position");--> statement-breakpoint
UPDATE "dances" SET "name" = 'Tanz der Regimentstochter', "sort_order" = 1 WHERE "key" = 'regimentstochter';--> statement-breakpoint
UPDATE "dances" SET "name" = 'Korpstanz', "sort_order" = 2 WHERE "key" = 'korps';--> statement-breakpoint
UPDATE "dances" SET "name" = 'Fußkorpstanz', "sort_order" = 3 WHERE "key" = 'fusskorps';--> statement-breakpoint
UPDATE "dances" SET "name" = 'Gardetanz', "sort_order" = 4 WHERE "key" = 'garde';--> statement-breakpoint
UPDATE "dances" SET "name" = 'Exerzieren', "sort_order" = 5 WHERE "key" = 'exerzieren';--> statement-breakpoint
DELETE FROM "assignments" WHERE "position" IS NULL;
