CREATE TABLE "accounts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" text NOT NULL,
	"kind" text NOT NULL,
	"balance" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_balance_non_negative" CHECK ("accounts"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "econ_activity" (
	"bucket" timestamp with time zone NOT NULL,
	"sector" text NOT NULL,
	"spend" bigint DEFAULT 0 NOT NULL,
	"output" bigint DEFAULT 0 NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "econ_activity_bucket_sector_pk" PRIMARY KEY("bucket","sector")
);
--> statement-breakpoint
CREATE TABLE "economy_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"total_supply" bigint NOT NULL,
	"circulating" bigint NOT NULL,
	"treasury" bigint NOT NULL,
	"cpi" double precision NOT NULL,
	"inflation_7d" double precision DEFAULT 0 NOT NULL,
	"policy_rate" double precision NOT NULL,
	"confidence" double precision NOT NULL,
	"gdp" bigint DEFAULT 0 NOT NULL,
	"nominal_spend" bigint DEFAULT 0 NOT NULL,
	"velocity" double precision DEFAULT 0 NOT NULL,
	"gini" double precision DEFAULT 0 NOT NULL,
	"active_users_24h" integer DEFAULT 0 NOT NULL,
	"active_users_7d" integer DEFAULT 0 NOT NULL,
	"total_users" integer DEFAULT 0 NOT NULL,
	"guilds" integer DEFAULT 0 NOT NULL,
	"tx_count_24h" integer DEFAULT 0 NOT NULL,
	"phase" text NOT NULL,
	"gold_price" double precision,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monetary_proposals" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "monetary_state" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"genesis_supply" bigint NOT NULL,
	"total_supply" bigint NOT NULL,
	"reference_supply" bigint NOT NULL,
	"cpi" double precision DEFAULT 100 NOT NULL,
	"wage_index" double precision DEFAULT 100 NOT NULL,
	"policy_rate" double precision DEFAULT 0.2 NOT NULL,
	"confidence" double precision DEFAULT 75 NOT NULL,
	"phase" text DEFAULT 'stable' NOT NULL,
	"demand_short" double precision,
	"demand_long" double precision,
	"baseline_users" integer DEFAULT 0 NOT NULL,
	"last_tick_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "operations" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"user_id" text,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
CREATE TABLE "supply_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"amount" bigint NOT NULL,
	"reason" text,
	"actor_id" text,
	"supply_before" bigint NOT NULL,
	"supply_after" bigint NOT NULL,
	"cpi_before" double precision,
	"cpi_after" double precision,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "transactions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"from_account_id" bigint,
	"to_account_id" bigint,
	"amount" bigint NOT NULL,
	"user_id" text,
	"counterparty_id" text,
	"guild_id" text,
	"actor_id" text,
	"operation_id" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reversed_by_id" bigint
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text DEFAULT '' NOT NULL,
	"display_name" text,
	"avatar" text,
	"locale" text,
	"detected_locale" text,
	"discord_created_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"total_xp" bigint DEFAULT 0 NOT NULL,
	"prestige" integer DEFAULT 0 NOT NULL,
	"energy" integer DEFAULT 100 NOT NULL,
	"energy_max" integer DEFAULT 100 NOT NULL,
	"energy_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"job_key" text,
	"daily_streak" integer DEFAULT 0 NOT NULL,
	"best_streak" integer DEFAULT 0 NOT NULL,
	"last_daily_at" timestamp with time zone,
	"streak_freezes" integer DEFAULT 0 NOT NULL,
	"credit_score" integer DEFAULT 600 NOT NULL,
	"reputation" integer DEFAULT 0 NOT NULL,
	"passive" boolean DEFAULT true NOT NULL,
	"passive_changed_at" timestamp with time zone,
	"jailed_until" timestamp with time zone,
	"bankrupt_until" timestamp with time zone,
	"frozen" boolean DEFAULT false NOT NULL,
	"net_worth" bigint DEFAULT 0 NOT NULL,
	"weekly_earned" bigint DEFAULT 0 NOT NULL,
	"week_key" text,
	"referral_code" text,
	"referred_by" text,
	"equipment" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"profile" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"flags" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "users_referral_code_unique" UNIQUE("referral_code")
);
--> statement-breakpoint
CREATE TABLE "world_state" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "auction_listings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"seller_id" text NOT NULL,
	"item_key" text NOT NULL,
	"quantity" integer NOT NULL,
	"instance_data" jsonb,
	"price" bigint NOT NULL,
	"fee" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"buyer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "casino_rounds" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"game" text NOT NULL,
	"bet" bigint NOT NULL,
	"payout" bigint DEFAULT 0 NOT NULL,
	"multiplier" double precision DEFAULT 0 NOT NULL,
	"result" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"server_seed_hash" text,
	"client_seed" text,
	"nonce" integer,
	"guild_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"ticker" text PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'stock' NOT NULL,
	"sector" text NOT NULL,
	"name" text NOT NULL,
	"emoji" text DEFAULT '🏢' NOT NULL,
	"total_shares" bigint NOT NULL,
	"float_shares" bigint NOT NULL,
	"price" double precision NOT NULL,
	"prev_close" double precision NOT NULL,
	"day_open" double precision NOT NULL,
	"fundamental" double precision NOT NULL,
	"sentiment" double precision DEFAULT 1 NOT NULL,
	"volatility" double precision NOT NULL,
	"dividend_yield" double precision DEFAULT 0 NOT NULL,
	"listed" boolean DEFAULT true NOT NULL,
	"halted_until" timestamp with time zone,
	"ipo" jsonb,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contract_contributions" (
	"contract_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"qty" integer DEFAULT 0 NOT NULL,
	"paid" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "contract_contributions_contract_id_user_id_pk" PRIMARY KEY("contract_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "contracts" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_key" text NOT NULL,
	"target_qty" integer NOT NULL,
	"delivered_qty" integer DEFAULT 0 NOT NULL,
	"reward_pool" bigint NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"buff" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"channel_id" text,
	"message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cooldowns" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cooldowns_user_id_key_pk" PRIMARY KEY("user_id","key")
);
--> statement-breakpoint
CREATE TABLE "deposits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"principal" bigint NOT NULL,
	"rate" double precision NOT NULL,
	"term_days" integer NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"matures_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"payout" bigint,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "fair_seeds" (
	"user_id" text PRIMARY KEY NOT NULL,
	"server_seed" text NOT NULL,
	"server_seed_hash" text NOT NULL,
	"client_seed" text NOT NULL,
	"nonce" integer DEFAULT 0 NOT NULL,
	"previous_server_seed" text,
	"previous_server_seed_hash" text,
	"previous_client_seed" text,
	"previous_nonce" integer,
	"rotated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"coverage" double precision NOT NULL,
	"premium" bigint NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"claims" integer DEFAULT 0 NOT NULL,
	"claimed_total" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "interactive_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"escrow" bigint DEFAULT 0 NOT NULL,
	"guild_id" text,
	"channel_id" text,
	"message_id" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"item_key" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"instance" boolean DEFAULT false NOT NULL,
	"durability" integer,
	"serial" integer,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_quantity_positive" CHECK ("inventory"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "ipo_subscriptions" (
	"ticker" text NOT NULL,
	"user_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"allocated" bigint DEFAULT 0 NOT NULL,
	"refunded" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ipo_subscriptions_ticker_user_id_pk" PRIMARY KEY("ticker","user_id")
);
--> statement-breakpoint
CREATE TABLE "items" (
	"key" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"rarity" text DEFAULT 'common' NOT NULL,
	"emoji" text DEFAULT '📦' NOT NULL,
	"base_price" bigint,
	"sell_value" bigint,
	"stackable" boolean DEFAULT true NOT NULL,
	"tradeable" boolean DEFAULT true NOT NULL,
	"in_shop" boolean DEFAULT false NOT NULL,
	"level_req" integer DEFAULT 1 NOT NULL,
	"max_supply" integer,
	"issued" integer DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"names" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"descriptions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"custom" boolean DEFAULT false NOT NULL,
	"customized" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"principal" bigint NOT NULL,
	"outstanding" bigint NOT NULL,
	"interest_paid" bigint DEFAULT 0 NOT NULL,
	"rate" double precision NOT NULL,
	"term_days" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_accrual_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lotteries" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"draw_at" timestamp with time zone NOT NULL,
	"ticket_price" bigint NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"total_tickets" integer DEFAULT 0 NOT NULL,
	"winner_id" text,
	"winning_ticket" integer,
	"prize" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"drawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "lottery_tickets" (
	"lottery_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"tickets" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "lottery_tickets_lottery_id_user_id_pk" PRIMARY KEY("lottery_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "market_history" (
	"item_key" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"price" double precision NOT NULL,
	"volume" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "market_history_item_key_bucket_pk" PRIMARY KEY("item_key","bucket")
);
--> statement-breakpoint
CREATE TABLE "market_state" (
	"item_key" text PRIMARY KEY NOT NULL,
	"pressure" double precision DEFAULT 0 NOT NULL,
	"stock" integer DEFAULT 0 NOT NULL,
	"last_price" double precision,
	"sold_total" bigint DEFAULT 0 NOT NULL,
	"bought_total" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"sector" text,
	"ticker" text,
	"impact" double precision DEFAULT 0 NOT NULL,
	"headline_key" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"posted" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_supply" (
	"property_key" text PRIMARY KEY NOT NULL,
	"issued" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "referrals" (
	"referred_id" text PRIMARY KEY NOT NULL,
	"referrer_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rewarded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "reminders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"sent" boolean DEFAULT false NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "season_progress" (
	"season_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"xp" bigint DEFAULT 0 NOT NULL,
	"premium" boolean DEFAULT false NOT NULL,
	"claimed_free" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claimed_premium" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "season_progress_season_id_user_id_pk" PRIMARY KEY("season_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "seasons" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" integer NOT NULL,
	"theme" text DEFAULT 'classic' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"results" jsonb
);
--> statement-breakpoint
CREATE TABLE "shop_deals" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text DEFAULT 'daily' NOT NULL,
	"item_key" text NOT NULL,
	"discount" double precision DEFAULT 0 NOT NULL,
	"markup" double precision DEFAULT 1 NOT NULL,
	"stock" integer NOT NULL,
	"sold" integer DEFAULT 0 NOT NULL,
	"per_user" integer DEFAULT 3 NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_candles" (
	"ticker" text NOT NULL,
	"bucket" timestamp with time zone NOT NULL,
	"open" double precision NOT NULL,
	"high" double precision NOT NULL,
	"low" double precision NOT NULL,
	"close" double precision NOT NULL,
	"volume" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "stock_candles_ticker_bucket_pk" PRIMARY KEY("ticker","bucket")
);
--> statement-breakpoint
CREATE TABLE "stock_holdings" (
	"user_id" text NOT NULL,
	"ticker" text NOT NULL,
	"shares" bigint DEFAULT 0 NOT NULL,
	"avg_cost" double precision DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_holdings_user_id_ticker_pk" PRIMARY KEY("user_id","ticker")
);
--> statement-breakpoint
CREATE TABLE "stock_orders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"ticker" text NOT NULL,
	"side" text NOT NULL,
	"type" text NOT NULL,
	"shares" bigint NOT NULL,
	"trigger_price" double precision NOT NULL,
	"escrow" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"filled_at" timestamp with time zone,
	"filled_price" double precision
);
--> statement-breakpoint
CREATE TABLE "stock_trades" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"ticker" text NOT NULL,
	"side" text NOT NULL,
	"shares" bigint NOT NULL,
	"price" double precision NOT NULL,
	"gross" bigint NOT NULL,
	"fee" bigint DEFAULT 0 NOT NULL,
	"tax" bigint DEFAULT 0 NOT NULL,
	"profit" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_achievements" (
	"user_id" text NOT NULL,
	"achievement_key" text NOT NULL,
	"tier" integer DEFAULT 0 NOT NULL,
	"unlocked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_achievements_user_id_achievement_key_pk" PRIMARY KEY("user_id","achievement_key")
);
--> statement-breakpoint
CREATE TABLE "user_businesses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"business_key" text NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"upgrades" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"total_earned" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_jobs" (
	"user_id" text NOT NULL,
	"job_key" text NOT NULL,
	"rank" integer DEFAULT 0 NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"shifts" integer DEFAULT 0 NOT NULL,
	"total_earned" bigint DEFAULT 0 NOT NULL,
	"last_shift_at" timestamp with time zone,
	CONSTRAINT "user_jobs_user_id_job_key_pk" PRIMARY KEY("user_id","job_key")
);
--> statement-breakpoint
CREATE TABLE "user_pets" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"pet_key" text NOT NULL,
	"name" text NOT NULL,
	"level" integer DEFAULT 1 NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"hunger" integer DEFAULT 100 NOT NULL,
	"happiness" integer DEFAULT 100 NOT NULL,
	"last_fed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"adopted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_properties" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"property_key" text NOT NULL,
	"serial" integer NOT NULL,
	"purchase_price" bigint NOT NULL,
	"last_rent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_quests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"quest_key" text NOT NULL,
	"period" text NOT NULL,
	"period_key" text NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"target" integer NOT NULL,
	"reward" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"completed_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_stats" (
	"user_id" text NOT NULL,
	"stat" text NOT NULL,
	"value" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "user_stats_user_id_stat_pk" PRIMARY KEY("user_id","stat")
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"source" text DEFAULT 'bot' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ban_appeals" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ban_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"text" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"response" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bans" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"reason" text NOT NULL,
	"evidence" text,
	"moderator_id" text,
	"source" text DEFAULT 'bot' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"lifted_at" timestamp with time zone,
	"lifted_by" text,
	"lift_reason" text,
	"dm_delivered" boolean,
	"appealable" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "command_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"guild_id" text,
	"command" text NOT NULL,
	"options" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"success" boolean DEFAULT true NOT NULL,
	"error" text,
	"latency_ms" integer,
	"shard_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "error_logs" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"reference" text,
	"message" text NOT NULL,
	"stack" text,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_participants" (
	"event_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"score" bigint DEFAULT 0 NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_participants_event_id_user_id_pk" PRIMARY KEY("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "giveaway_entries" (
	"giveaway_id" bigint NOT NULL,
	"user_id" text NOT NULL,
	"weight" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "giveaway_entries_giveaway_id_user_id_pk" PRIMARY KEY("giveaway_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "giveaways" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"message_id" text,
	"title" text NOT NULL,
	"prize" jsonb NOT NULL,
	"winners_count" integer DEFAULT 1 NOT NULL,
	"requirements" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"host_id" text,
	"winners" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entries_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "global_effects" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"multiplier" double precision DEFAULT 1 NOT NULL,
	"starts_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"source" text,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guild_blacklist" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"moderator_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guild_configs" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"name" text,
	"icon" text,
	"locale" text,
	"disabled_modules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"announce_channel_id" text,
	"leaderboard_public" boolean DEFAULT true NOT NULL,
	"member_count" integer,
	"owner_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guild_users" (
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"commands" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "guild_users_guild_id_user_id_pk" PRIMARY KEY("guild_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"name" text PRIMARY KEY NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_duration_ms" integer,
	"last_error" text,
	"runs" integer DEFAULT 0 NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leaderboard_cache" (
	"board" text PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text,
	"message_id" text,
	"state" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"auto" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"results" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "security_flags" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"severity" integer DEFAULT 1 NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reviewed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shard_status" (
	"shard_id" integer PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"guilds" integer DEFAULT 0 NOT NULL,
	"users" integer DEFAULT 0 NOT NULL,
	"ping" integer DEFAULT 0 NOT NULL,
	"memory_mb" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "staff" (
	"user_id" text PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"permissions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"note" text,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text,
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"subject" text,
	"status" text DEFAULT 'open' NOT NULL,
	"claimed_by" text,
	"closed_by" text,
	"close_reason" text,
	"rating" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_owner_kind_uq" ON "accounts" USING btree ("owner_type","owner_id","kind");--> statement-breakpoint
CREATE INDEX "accounts_kind_balance_idx" ON "accounts" USING btree ("kind","balance");--> statement-breakpoint
CREATE INDEX "economy_snapshots_taken_idx" ON "economy_snapshots" USING btree ("taken_at");--> statement-breakpoint
CREATE INDEX "monetary_proposals_status_idx" ON "monetary_proposals" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "supply_events_created_idx" ON "supply_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tx_from_idx" ON "transactions" USING btree ("from_account_id","created_at");--> statement-breakpoint
CREATE INDEX "tx_to_idx" ON "transactions" USING btree ("to_account_id","created_at");--> statement-breakpoint
CREATE INDEX "tx_user_idx" ON "transactions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "tx_counterparty_idx" ON "transactions" USING btree ("counterparty_id","created_at");--> statement-breakpoint
CREATE INDEX "tx_type_idx" ON "transactions" USING btree ("type","created_at");--> statement-breakpoint
CREATE INDEX "tx_created_idx" ON "transactions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tx_operation_idx" ON "transactions" USING btree ("operation_id");--> statement-breakpoint
CREATE INDEX "users_net_worth_idx" ON "users" USING btree ("net_worth");--> statement-breakpoint
CREATE INDEX "users_level_idx" ON "users" USING btree ("prestige","level","total_xp");--> statement-breakpoint
CREATE INDEX "users_weekly_idx" ON "users" USING btree ("weekly_earned");--> statement-breakpoint
CREATE INDEX "users_streak_idx" ON "users" USING btree ("daily_streak");--> statement-breakpoint
CREATE INDEX "users_last_active_idx" ON "users" USING btree ("last_active_at");--> statement-breakpoint
CREATE INDEX "auction_status_idx" ON "auction_listings" USING btree ("status","item_key");--> statement-breakpoint
CREATE INDEX "auction_seller_idx" ON "auction_listings" USING btree ("seller_id");--> statement-breakpoint
CREATE INDEX "auction_expires_idx" ON "auction_listings" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "casino_rounds_user_idx" ON "casino_rounds" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "casino_rounds_game_idx" ON "casino_rounds" USING btree ("game","created_at");--> statement-breakpoint
CREATE INDEX "contracts_status_idx" ON "contracts" USING btree ("status","ends_at");--> statement-breakpoint
CREATE INDEX "deposits_user_idx" ON "deposits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "deposits_status_idx" ON "deposits" USING btree ("status","matures_at");--> statement-breakpoint
CREATE INDEX "insurance_user_idx" ON "insurance_policies" USING btree ("user_id","type","status");--> statement-breakpoint
CREATE INDEX "sessions_status_idx" ON "interactive_sessions" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "interactive_sessions" USING btree ("user_id","kind","status");--> statement-breakpoint
CREATE INDEX "inventory_user_idx" ON "inventory" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "inventory_item_idx" ON "inventory" USING btree ("item_key");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_stack_uq" ON "inventory" USING btree ("user_id","item_key") WHERE instance = false;--> statement-breakpoint
CREATE INDEX "items_category_idx" ON "items" USING btree ("category");--> statement-breakpoint
CREATE INDEX "loans_user_idx" ON "loans" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "loans_status_idx" ON "loans" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "lotteries_status_idx" ON "lotteries" USING btree ("status","draw_at");--> statement-breakpoint
CREATE INDEX "news_created_idx" ON "news" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "news_posted_idx" ON "news" USING btree ("posted");--> statement-breakpoint
CREATE INDEX "referrals_referrer_idx" ON "referrals" USING btree ("referrer_id");--> statement-breakpoint
CREATE INDEX "reminders_due_idx" ON "reminders" USING btree ("sent","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reminders_pending_uq" ON "reminders" USING btree ("user_id","kind") WHERE sent = false;--> statement-breakpoint
CREATE INDEX "season_progress_xp_idx" ON "season_progress" USING btree ("season_id","xp");--> statement-breakpoint
CREATE INDEX "shop_deals_active_idx" ON "shop_deals" USING btree ("kind","ends_at");--> statement-breakpoint
CREATE INDEX "stock_holdings_ticker_idx" ON "stock_holdings" USING btree ("ticker");--> statement-breakpoint
CREATE INDEX "stock_orders_open_idx" ON "stock_orders" USING btree ("status","ticker");--> statement-breakpoint
CREATE INDEX "stock_orders_user_idx" ON "stock_orders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "stock_trades_user_idx" ON "stock_trades" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_trades_ticker_idx" ON "stock_trades" USING btree ("ticker","created_at");--> statement-breakpoint
CREATE INDEX "user_businesses_user_idx" ON "user_businesses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_pets_user_idx" ON "user_pets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_properties_user_idx" ON "user_properties" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_quests_uq" ON "user_quests" USING btree ("user_id","quest_key","period_key");--> statement-breakpoint
CREATE INDEX "user_quests_user_idx" ON "user_quests" USING btree ("user_id","period_key");--> statement-breakpoint
CREATE INDEX "user_stats_stat_idx" ON "user_stats" USING btree ("stat","value");--> statement-breakpoint
CREATE INDEX "audit_logs_created_idx" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "audit_logs_target_idx" ON "audit_logs" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "ban_appeals_status_idx" ON "ban_appeals" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ban_appeals_ban_idx" ON "ban_appeals" USING btree ("ban_id");--> statement-breakpoint
CREATE INDEX "bans_user_idx" ON "bans" USING btree ("user_id","active");--> statement-breakpoint
CREATE INDEX "bans_active_idx" ON "bans" USING btree ("active","expires_at");--> statement-breakpoint
CREATE INDEX "command_logs_created_idx" ON "command_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "command_logs_user_idx" ON "command_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "command_logs_command_idx" ON "command_logs" USING btree ("command","created_at");--> statement-breakpoint
CREATE INDEX "error_logs_created_idx" ON "error_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "giveaways_status_idx" ON "giveaways" USING btree ("status","ends_at");--> statement-breakpoint
CREATE INDEX "global_effects_ends_idx" ON "global_effects" USING btree ("ends_at");--> statement-breakpoint
CREATE INDEX "guild_users_user_idx" ON "guild_users" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "live_events_status_idx" ON "live_events" USING btree ("status","starts_at");--> statement-breakpoint
CREATE INDEX "security_flags_status_idx" ON "security_flags" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "security_flags_user_idx" ON "security_flags" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tickets_status_idx" ON "tickets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tickets_user_idx" ON "tickets" USING btree ("user_id");