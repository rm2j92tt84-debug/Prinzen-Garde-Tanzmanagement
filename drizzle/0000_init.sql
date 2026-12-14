CREATE TABLE "app_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parade_id" uuid NOT NULL,
	"dance_id" integer NOT NULL,
	"dancer_id" uuid NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "assignment_unique" UNIQUE("parade_id","dance_id","dancer_id")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"details" jsonb
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dance_conflicts" (
	"dance_a" integer NOT NULL,
	"dance_b" integer NOT NULL,
	CONSTRAINT "dance_conflicts_dance_a_dance_b_pk" PRIMARY KEY("dance_a","dance_b")
);
--> statement-breakpoint
CREATE TABLE "dancer_dances" (
	"dancer_id" uuid NOT NULL,
	"dance_id" integer NOT NULL,
	CONSTRAINT "dancer_dances_dancer_id_dance_id_pk" PRIMARY KEY("dancer_id","dance_id")
);
--> statement-breakpoint
CREATE TABLE "dancers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"role" text,
	"restrictions" text,
	"max_dances_per_parade" integer,
	"photo_url" text,
	"active" boolean DEFAULT true NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dances" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"default_size" integer DEFAULT 3 NOT NULL,
	CONSTRAINT "dances_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "day_attendance" (
	"day_id" uuid NOT NULL,
	"dancer_id" uuid NOT NULL,
	CONSTRAINT "day_attendance_day_id_dancer_id_pk" PRIMARY KEY("day_id","dancer_id")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dancer_id" uuid NOT NULL,
	"day_id" uuid,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"read_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parade_absences" (
	"parade_id" uuid NOT NULL,
	"dancer_id" uuid NOT NULL,
	CONSTRAINT "parade_absences_parade_id_dancer_id_pk" PRIMARY KEY("parade_id","dancer_id")
);
--> statement-breakpoint
CREATE TABLE "parade_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"date" date NOT NULL,
	"title" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"attendance_confirmed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parade_slots" (
	"parade_id" uuid NOT NULL,
	"dance_id" integer NOT NULL,
	"size" integer NOT NULL,
	CONSTRAINT "parade_slots_parade_id_dance_id_pk" PRIMARY KEY("parade_id","dance_id")
);
--> statement-breakpoint
CREATE TABLE "parades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_id" uuid NOT NULL,
	"start_time" text NOT NULL,
	"name" text NOT NULL,
	"location" text
);
--> statement-breakpoint
CREATE TABLE "publications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"day_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text,
	"role" text NOT NULL,
	"dancer_id" uuid,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_parade_id_parades_id_fk" FOREIGN KEY ("parade_id") REFERENCES "public"."parades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_dance_id_dances_id_fk" FOREIGN KEY ("dance_id") REFERENCES "public"."dances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dance_conflicts" ADD CONSTRAINT "dance_conflicts_dance_a_dances_id_fk" FOREIGN KEY ("dance_a") REFERENCES "public"."dances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dance_conflicts" ADD CONSTRAINT "dance_conflicts_dance_b_dances_id_fk" FOREIGN KEY ("dance_b") REFERENCES "public"."dances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dancer_dances" ADD CONSTRAINT "dancer_dances_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dancer_dances" ADD CONSTRAINT "dancer_dances_dance_id_dances_id_fk" FOREIGN KEY ("dance_id") REFERENCES "public"."dances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_attendance" ADD CONSTRAINT "day_attendance_day_id_parade_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."parade_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "day_attendance" ADD CONSTRAINT "day_attendance_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_day_id_parade_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."parade_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parade_absences" ADD CONSTRAINT "parade_absences_parade_id_parades_id_fk" FOREIGN KEY ("parade_id") REFERENCES "public"."parades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parade_absences" ADD CONSTRAINT "parade_absences_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parade_days" ADD CONSTRAINT "parade_days_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parade_slots" ADD CONSTRAINT "parade_slots_parade_id_parades_id_fk" FOREIGN KEY ("parade_id") REFERENCES "public"."parades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parade_slots" ADD CONSTRAINT "parade_slots_dance_id_dances_id_fk" FOREIGN KEY ("dance_id") REFERENCES "public"."dances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parades" ADD CONSTRAINT "parades_day_id_parade_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."parade_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_day_id_parade_days_id_fk" FOREIGN KEY ("day_id") REFERENCES "public"."parade_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_dancer_id_dancers_id_fk" FOREIGN KEY ("dancer_id") REFERENCES "public"."dancers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignments_parade_idx" ON "assignments" USING btree ("parade_id");--> statement-breakpoint
CREATE INDEX "notifications_dancer_idx" ON "notifications" USING btree ("dancer_id");--> statement-breakpoint
CREATE INDEX "parades_day_idx" ON "parades" USING btree ("day_id");