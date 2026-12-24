-- REVIEW-ONLY CANDIDATE. DO NOT APPLY.
-- Generated from the live production catalog snapshot (public, private, baran_private).
-- Schema-only; excludes row data, role creation, runtime sequence values, Supabase-managed schemas/platform objects, and baran_private_backup.
-- Application relations/functions/sequences are created as postgres; the existing public schema owner is assumed to be pg_database_owner.
-- Captured public object ACLs and schema-scoped default privileges are reconstructed below; required Supabase roles must already exist.
-- Identity-owned sequences are created by their IDENTITY columns; their sequence options are adjusted afterward.
-- Requires isolated Supabase-compatible round-trip validation before any use.
SET check_function_bodies = off;

CREATE SEQUENCE public."baran_member_number_seq" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE public."account_recovery_audit" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "target_user_id" uuid NOT NULL,
  "admin_id" uuid NOT NULL,
  "action" text NOT NULL,
  "target_email" text NOT NULL,
  "verified_facts" text[] NOT NULL,
  "verification_notes" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."admin_audit_log" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "admin_id" uuid,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "actor_type" text DEFAULT 'admin'::text NOT NULL
);
CREATE TABLE public."admin_finance_entries" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "entry_type" text NOT NULL,
  "title" text NOT NULL,
  "product_name" text,
  "quantity" integer DEFAULT 1 NOT NULL,
  "unit_sale_price" numeric(20,8),
  "unit_cost_price" numeric(20,8),
  "amount" numeric(20,8) NOT NULL,
  "cost_amount" numeric(20,8) DEFAULT 0 NOT NULL,
  "currency" text NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "order_id" uuid,
  "deposit_request_id" uuid,
  "actor_type" text DEFAULT 'admin'::text NOT NULL
);
CREATE TABLE public."admin_treasury_entries" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "entry_type" text NOT NULL,
  "title" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "currency" text NOT NULL,
  "reference" text,
  "notes" text DEFAULT ''::text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."admin_users" (
  "user_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."admin_wallet_advances" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "idempotency_key" text NOT NULL,
  "user_id" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "currency" text NOT NULL,
  "note" text NOT NULL,
  "wallet_transaction_id" uuid,
  "finance_entry_id" uuid,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "transfer_reference" text,
  "settled_at" timestamp with time zone
);
CREATE TABLE public."ai_usage_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "function_name" text NOT NULL,
  "feature" text NOT NULL,
  "actor_user_id" uuid,
  "route" text DEFAULT 'openai'::text NOT NULL,
  "usage_status" text DEFAULT 'attempted'::text NOT NULL,
  "model" text,
  "input_tokens" bigint DEFAULT 0 NOT NULL,
  "output_tokens" bigint DEFAULT 0 NOT NULL,
  "total_tokens" bigint DEFAULT 0 NOT NULL,
  "status_code" integer,
  "duration_ms" integer,
  "error_code" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
);
CREATE TABLE public."baran_admin_chat_presence" (
  "admin_user_id" uuid NOT NULL,
  "conversation_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."baran_admin_chat_presence" IS 'Server-only heartbeat for the admin private-chat push suppression; never exposed to customer clients.';
CREATE TABLE public."baran_admin_memory" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "category" text DEFAULT 'operational'::text NOT NULL,
  "content" text NOT NULL,
  "source" text DEFAULT 'admin_chat'::text NOT NULL,
  "created_by" uuid,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_admin_work_plan" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "task_code" text NOT NULL,
  "title" text NOT NULL,
  "area" text NOT NULL,
  "priority" text NOT NULL,
  "evidence" text NOT NULL,
  "impact" text NOT NULL,
  "next_step" text NOT NULL,
  "success_criteria" text NOT NULL,
  "status" text DEFAULT 'new'::text NOT NULL,
  "requires_approval" boolean DEFAULT true NOT NULL,
  "approval_note" text,
  "created_by" uuid,
  "updated_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "assigned_to" uuid,
  "moderator_note" text,
  "moderator_updated_at" timestamp with time zone
);
CREATE TABLE public."baran_auto_support_queue" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "feedback_id" uuid NOT NULL,
  "ticket_code" text,
  "state" text DEFAULT 'queued'::text NOT NULL,
  "reason" text,
  "generated_reply" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "processed_at" timestamp with time zone
);
CREATE TABLE public."baran_club_controls" (
  "id" smallint DEFAULT 1 NOT NULL,
  "club_enabled" boolean DEFAULT false NOT NULL,
  "points_enabled" boolean DEFAULT false NOT NULL,
  "activated_at" timestamp with time zone,
  "activated_by" uuid,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_customer_chat_presence" (
  "customer_user_id" uuid NOT NULL,
  "conversation_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."baran_customer_chat_presence" IS 'Server-only heartbeat used to suppress Rahaf direct-chat phone pushes while she is viewing the conversation.';
CREATE TABLE public."baran_direct_conversations" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "customer_id" uuid NOT NULL,
  "started_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_message" text,
  "last_message_at" timestamp with time zone
);
COMMENT ON TABLE public."baran_direct_conversations" IS 'Private one-to-one admin/customer conversations. Access only through authenticated baran-direct-chat Edge Function.';
CREATE TABLE public."baran_direct_messages" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "conversation_id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "sender_role" text NOT NULL,
  "message" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone
);
COMMENT ON TABLE public."baran_direct_messages" IS 'Private messages for Baran direct conversations. Access only through authenticated baran-direct-chat Edge Function.';
CREATE TABLE public."baran_guest_support_messages" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "ticket_id" uuid NOT NULL,
  "sender_role" text NOT NULL,
  "message" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone
);
COMMENT ON TABLE public."baran_guest_support_messages" IS 'Conversation messages for visitor support tickets; accessed only through the baran-guest-support Edge Function.';
CREATE TABLE public."baran_guest_support_tickets" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "ticket_code" text NOT NULL,
  "email" text NOT NULL,
  "subject" text NOT NULL,
  "initial_message" text NOT NULL,
  "secret_hash" text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "priority" text DEFAULT 'normal'::text NOT NULL,
  "assistant_reason" text,
  "assistant_draft" text,
  "admin_read_at" timestamp with time zone,
  "last_customer_message_at" timestamp with time zone,
  "last_admin_message_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."baran_guest_support_tickets" IS 'Unauthenticated visitor support tickets; accessed only through the baran-guest-support Edge Function.';
CREATE TABLE public."baran_homscard_audit_items" (
  "run_id" uuid NOT NULL,
  "product_id" text NOT NULL,
  "product_name" text DEFAULT ''::text NOT NULL,
  "product_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "page_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "page_status" text DEFAULT 'not_checked'::text NOT NULL,
  "page_error" text,
  "audit_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_homscard_audit_runs" (
  "run_id" uuid NOT NULL,
  "created_by" uuid NOT NULL,
  "catalog_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_homscard_catalog_cache" (
  "product_id" text NOT NULL,
  "product_name" text DEFAULT ''::text NOT NULL,
  "product_data" jsonb NOT NULL,
  "content_hash" text NOT NULL,
  "is_present" boolean DEFAULT true NOT NULL,
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_homscard_catalog_change_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "sync_run_id" uuid NOT NULL,
  "product_id" text NOT NULL,
  "product_name" text NOT NULL,
  "event_type" text NOT NULL,
  "old_value" jsonb,
  "new_value" jsonb,
  "detected_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_homscard_catalog_sync_runs" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "status" text DEFAULT 'running'::text NOT NULL,
  "product_count" integer DEFAULT 0 NOT NULL,
  "added_count" integer DEFAULT 0 NOT NULL,
  "changed_count" integer DEFAULT 0 NOT NULL,
  "removed_count" integer DEFAULT 0 NOT NULL,
  "duration_ms" integer,
  "error_message" text,
  "source" text DEFAULT 'cron'::text NOT NULL
);
CREATE TABLE public."baran_homscard_import_registry" (
  "supplier_id" uuid NOT NULL,
  "supplier_sku" text NOT NULL,
  "product_id" uuid NOT NULL,
  "source_name" text DEFAULT ''::text NOT NULL,
  "source_category" text DEFAULT ''::text NOT NULL,
  "source_type" text DEFAULT ''::text NOT NULL,
  "classification_status" text DEFAULT 'unclassified'::text NOT NULL,
  "supplier_available" boolean,
  "supplier_availability" text DEFAULT 'unknown'::text NOT NULL,
  "pricing_ready" boolean DEFAULT false NOT NULL,
  "delivery_ready" boolean DEFAULT false NOT NULL,
  "input_ready" boolean DEFAULT false NOT NULL,
  "admin_enabled" boolean DEFAULT false NOT NULL,
  "admin_stopped" boolean DEFAULT false NOT NULL,
  "sale_enabled" boolean DEFAULT false NOT NULL,
  "source_params" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "source_qty_values" jsonb,
  "last_imported_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_notification_preferences" (
  "user_id" uuid NOT NULL,
  "support_enabled" boolean DEFAULT true NOT NULL,
  "wallet_enabled" boolean DEFAULT true NOT NULL,
  "orders_enabled" boolean DEFAULT true NOT NULL,
  "offers_enabled" boolean DEFAULT true NOT NULL,
  "security_enabled" boolean DEFAULT true NOT NULL,
  "quiet_hours_enabled" boolean DEFAULT false NOT NULL,
  "quiet_hours_start" time without time zone DEFAULT '22:00:00'::time without time zone NOT NULL,
  "quiet_hours_end" time without time zone DEFAULT '08:00:00'::time without time zone NOT NULL,
  "timezone" text DEFAULT 'UTC'::text NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_notifications" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "recipient_id" uuid NOT NULL,
  "audience" text NOT NULL,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "entity_type" text,
  "entity_id" uuid,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_push_delivery_logs" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "notification_id" uuid NOT NULL,
  "subscription_id" uuid NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "attempt_count" integer DEFAULT 0 NOT NULL,
  "http_status" integer,
  "error_code" text,
  "last_error" text,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_push_subscriptions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "expiration_time" bigint,
  "user_agent" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_staff_roles" (
  "user_id" uuid NOT NULL,
  "role" text DEFAULT 'moderator'::text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baran_support_messages" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "feedback_id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "sender_role" text NOT NULL,
  "message" text NOT NULL,
  "message_type" text DEFAULT 'message'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone,
  "attachment_path" text,
  "attachment_name" text,
  "attachment_mime" text,
  "attachment_size" bigint
);
COMMENT ON COLUMN public."baran_support_messages"."read_at" IS 'Timestamp when the other conversation party read this message.';
COMMENT ON COLUMN public."baran_support_messages"."attachment_path" IS 'Private Storage object path; downloads are served with short-lived signed URLs by baran-support-center.';
COMMENT ON TABLE public."baran_support_messages" IS 'Append-only support conversation messages. Client roles are denied; access is mediated by baran-support-center Edge Function.';
CREATE TABLE public."baran_visitor_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "session_id" uuid NOT NULL,
  "page_path" text NOT NULL,
  "country_code" text,
  "device_type" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_backup_snapshots" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "snapshot_json" jsonb NOT NULL,
  "row_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_external_sales" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "product_name" text NOT NULL,
  "customer_name" text DEFAULT ''::text NOT NULL,
  "player_id" text DEFAULT ''::text NOT NULL,
  "supplier_id" uuid NOT NULL,
  "supplier_name_snapshot" text NOT NULL,
  "sale_amount" numeric(20,6) NOT NULL,
  "sale_currency" text NOT NULL,
  "sale_exchange_rate" numeric(20,6) NOT NULL,
  "sale_usd_equivalent" numeric(20,6) NOT NULL,
  "supplier_cost_amount" numeric(20,6) NOT NULL,
  "supplier_cost_currency" text NOT NULL,
  "supplier_cost_exchange_rate" numeric(20,6) NOT NULL,
  "supplier_cost_usd_equivalent" numeric(20,6) NOT NULL,
  "profit_usd_equivalent" numeric(20,6) GENERATED ALWAYS AS ((sale_usd_equivalent - supplier_cost_usd_equivalent)) STORED,
  "payment_method" text NOT NULL,
  "customer_reference" text DEFAULT ''::text NOT NULL,
  "supplier_reference" text DEFAULT ''::text NOT NULL,
  "notes" text DEFAULT ''::text NOT NULL,
  "idempotency_key" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_finance_entries" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid,
  "entry_type" text NOT NULL,
  "title" text NOT NULL,
  "amount" numeric(20,6) NOT NULL,
  "currency" text NOT NULL,
  "exchange_rate" numeric(20,6),
  "amount_usd_equivalent" numeric(20,6),
  "status" text DEFAULT 'posted'::text NOT NULL,
  "description" text DEFAULT ''::text NOT NULL,
  "external_reference" text,
  "idempotency_key" text,
  "reversal_of" uuid,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "external_sale_id" uuid
);
CREATE TABLE public."baro_manual_product_price_history" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "product_code" text NOT NULL,
  "changed_by" uuid,
  "previous_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "new_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_settings" (
  "id" text DEFAULT 'main'::text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "usd_syp_rate" numeric(20,6),
  "low_margin_percent" numeric(6,2) DEFAULT 15 NOT NULL,
  "default_currency" text DEFAULT 'USD'::text NOT NULL,
  "settings_json" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE public."baro_manual_supplier_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "supplier_id" uuid NOT NULL,
  "order_id" uuid,
  "event_type" text NOT NULL,
  "rating" smallint,
  "details" text DEFAULT ''::text NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_supplier_products" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "supplier_id" uuid NOT NULL,
  "product_code" text NOT NULL,
  "supplier_sku" text,
  "unit_cost" numeric(20,6) NOT NULL,
  "currency" text NOT NULL,
  "lead_time_hours" integer,
  "is_preferred" boolean DEFAULT false NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "notes" text DEFAULT ''::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "exchange_rate_snapshot" numeric(20,6)
);
CREATE TABLE public."baro_manual_suppliers" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "contact_name" text,
  "contact_phone" text,
  "contact_email" text,
  "notes" text DEFAULT ''::text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."baro_manual_wallet_holds" (
  "order_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "amount" numeric NOT NULL,
  "currency" text NOT NULL,
  "exchange_rate_snapshot" numeric NOT NULL,
  "status" text DEFAULT 'reserved'::text NOT NULL,
  "hold_transaction_id" uuid,
  "refund_transaction_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "settled_at" timestamp with time zone
);
CREATE TABLE public."baro_staff_permissions" (
  "user_id" uuid NOT NULL,
  "permission_key" text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "granted_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."coupon_redemptions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "coupon_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "discount_amount" numeric(12,2) NOT NULL,
  "currency" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."coupon_redemptions" IS 'Server-created coupon redemption ledger linked to a single order.';
CREATE TABLE public."customer_account_controls" (
  "user_id" uuid NOT NULL,
  "status" text DEFAULT 'active'::text NOT NULL,
  "reason" text,
  "banned_until" timestamp with time zone,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."customer_admin_notes" (
  "user_id" uuid NOT NULL,
  "note" text DEFAULT ''::text NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."customer_auth_attempts" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "identifier_hash" text NOT NULL,
  "ip_hash" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."customer_feedback" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "feedback_type" text NOT NULL,
  "subject" text,
  "message" text NOT NULL,
  "rating" smallint,
  "order_id" uuid,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "admin_reply" text,
  "reviewed_at" timestamp with time zone,
  "reviewer_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ticket_code" text,
  "admin_read_at" timestamp with time zone,
  "priority" text DEFAULT 'normal'::text NOT NULL,
  "assigned_admin_id" uuid,
  "attachments_enabled" boolean DEFAULT false NOT NULL
);
COMMENT ON COLUMN public."customer_feedback"."attachments_enabled" IS 'When true, support participants may upload private attachments for this ticket; defaults off.';
CREATE TABLE public."customer_loyalty" (
  "user_id" uuid NOT NULL,
  "points_balance" bigint DEFAULT 0 NOT NULL,
  "lifetime_earned" bigint DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."customer_presence" (
  "user_id" uuid NOT NULL,
  "session_id" uuid NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."customer_presence" IS 'Private customer online heartbeat; accessible only to trusted server-side service role.';
CREATE TABLE public."customer_referrals" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "referrer_user_id" uuid NOT NULL,
  "referred_user_id" uuid NOT NULL,
  "referral_code" text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "qualified_order_id" uuid,
  "reward_points" bigint DEFAULT 0 NOT NULL,
  "admin_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "qualified_at" timestamp with time zone,
  "reviewed_at" timestamp with time zone,
  "reviewed_by" uuid
);
CREATE TABLE public."customer_security_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid,
  "actor_id" uuid,
  "event_type" text NOT NULL,
  "severity" text DEFAULT 'info'::text NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."customer_vip_tags" (
  "user_id" uuid NOT NULL,
  "is_vip" boolean DEFAULT true NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."customer_vip_tags" IS 'Internal admin-only VIP labels. Does not grant discounts, wallet changes, or account permissions.';
CREATE TABLE public."deposit_requests" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "payment_method" text DEFAULT 'sham_cash'::text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "currency" text NOT NULL,
  "transfer_reference" text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "reviewed_at" timestamp with time zone,
  "reviewer_id" uuid,
  "receipt_path" text,
  "request_source" text DEFAULT 'customer'::text NOT NULL,
  "reviewer_type" text DEFAULT 'admin'::text NOT NULL
);
CREATE TABLE public."fx_rate_snapshots" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "provider" text NOT NULL,
  "city" text DEFAULT 'damascus'::text NOT NULL,
  "currency" text DEFAULT 'USD'::text NOT NULL,
  "buy_new" numeric(20,6) NOT NULL,
  "sell_new" numeric(20,6) NOT NULL,
  "buy_old" numeric(20,6) NOT NULL,
  "sell_old" numeric(20,6) NOT NULL,
  "source_updated_at" timestamp with time zone NOT NULL,
  "fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."fx_rate_state" (
  "id" text DEFAULT 'main'::text NOT NULL,
  "city" text DEFAULT 'damascus'::text NOT NULL,
  "auto_update_enabled" boolean DEFAULT true NOT NULL,
  "status" text DEFAULT 'waiting'::text NOT NULL,
  "last_attempt_at" timestamp with time zone,
  "last_manual_at" timestamp with time zone,
  "last_success_at" timestamp with time zone,
  "applied_rate_old" numeric(20,6),
  "source_difference_percent" numeric(10,4),
  "last_error" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."leo_manual_order_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL,
  "actor_id" uuid,
  "event_type" text NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."leo_manual_orders" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "product_code" text NOT NULL,
  "player_id" text NOT NULL,
  "product_name_snapshot" text NOT NULL,
  "customer_price_usd" numeric(12,4),
  "customer_price_syp" numeric(18,2),
  "supplier_cost_usd" numeric(12,4),
  "supplier_reference" text,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "internal_notes" text DEFAULT ''::text NOT NULL,
  "exception_reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "quantity" integer DEFAULT 1 NOT NULL,
  "customer_note" text DEFAULT ''::text NOT NULL,
  "payment_status" text DEFAULT 'awaiting_quote'::text NOT NULL,
  "payment_method" text,
  "customer_message" text DEFAULT ''::text NOT NULL,
  "idempotency_key" uuid,
  "displayed_price_usd_snapshot" numeric(20,6),
  "displayed_price_syp_snapshot" numeric(20,2),
  "displayed_price_captured_at" timestamp with time zone,
  "displayed_exchange_rate_snapshot" numeric(20,6),
  "supplier_id_snapshot" uuid,
  "supplier_cost_usd_snapshot" numeric(20,6),
  "payment_exchange_rate_snapshot" numeric(20,6),
  "wallet_charge_mode" text DEFAULT 'legacy_reserved'::text NOT NULL,
  "wallet_charged_at" timestamp with time zone,
  "coupon_id" uuid,
  "coupon_discount_usd" numeric(12,2) DEFAULT 0 NOT NULL,
  "coupon_discount_amount" numeric(18,2),
  "coupon_discount_currency" text
);
CREATE TABLE public."leo_manual_products" (
  "product_code" text NOT NULL,
  "category_id" text NOT NULL,
  "group_id" text NOT NULL,
  "product_name" text NOT NULL,
  "input_label" text NOT NULL,
  "reference_cost_usd" numeric(12,4),
  "reference_cost_date" date,
  "supplier_cost_usd" numeric(12,4),
  "sale_price_usd" numeric(12,4),
  "sale_price_syp" numeric(18,2),
  "catalog_visible" boolean DEFAULT false NOT NULL,
  "purchase_enabled" boolean DEFAULT false NOT NULL,
  "admin_notes" text DEFAULT ''::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "supplier_id" uuid,
  "supplier_sku" text,
  "supplier_cost_currency" text DEFAULT 'USD'::text NOT NULL,
  "margin_alert_percent" numeric(6,2)
);
CREATE TABLE public."loyalty_coupons" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "code" text NOT NULL,
  "discount_amount_usd" numeric(12,2) DEFAULT 1.00 NOT NULL,
  "points_spent" bigint DEFAULT 1000 NOT NULL,
  "status" text DEFAULT 'active'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "redeemed_at" timestamp with time zone,
  "redeemed_order_id" uuid,
  "redeemed_order_type" text
);
CREATE TABLE public."loyalty_tiers" (
  "tier_code" text NOT NULL,
  "tier_name" text NOT NULL,
  "min_lifetime_points" bigint NOT NULL,
  "sort_order" integer NOT NULL,
  "badge_emoji" text DEFAULT '⭐'::text NOT NULL,
  "benefits" text[] DEFAULT '{}'::text[] NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."loyalty_transactions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "points" bigint NOT NULL,
  "transaction_type" text NOT NULL,
  "description" text NOT NULL,
  "order_id" uuid,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "manual_order_id" uuid
);
CREATE TABLE public."order_fulfillment" (
  "order_id" uuid NOT NULL,
  "supplier_id" uuid,
  "supplier_reference" text,
  "supplier_status" text DEFAULT 'not_sent'::text NOT NULL,
  "internal_notes" text DEFAULT ''::text NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "supplier_unit_cost" numeric(20,8),
  "supplier_total_cost" numeric(20,8),
  "supplier_cost_currency" text,
  "supplier_cost_exchange_rate" numeric(18,6),
  "dispatch_state" text DEFAULT 'not_queued'::text NOT NULL,
  "dispatch_attempt_count" integer DEFAULT 0 NOT NULL,
  "last_dispatch_at" timestamp with time zone,
  "next_retry_at" timestamp with time zone,
  "refund_status" text DEFAULT 'not_required'::text NOT NULL,
  "refund_transaction_id" uuid,
  "failure_reason" text,
  "idempotency_key" text,
  "supplier_delivery" text,
  "supplier_order_uuid" uuid
);
CREATE TABLE public."order_status_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL,
  "old_status" text,
  "new_status" text NOT NULL,
  "customer_message" text DEFAULT ''::text NOT NULL,
  "changed_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."orders" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "product_code" text NOT NULL,
  "player_id" text,
  "quantity" integer DEFAULT 1 NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "exchange_rate" numeric(18,4),
  "unit_price_usd" numeric(18,8),
  "unit_price_syp" numeric(18,6),
  "total_price_usd" numeric(20,8),
  "total_price_syp" numeric(18,2),
  "payment_currency" text,
  "client_request_id" uuid
);
CREATE TABLE public."product_storefront_placements" (
  "product_id" uuid NOT NULL,
  "category_id" uuid NOT NULL,
  "is_visible" boolean DEFAULT true NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."products" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "product_code" text NOT NULL,
  "category" text NOT NULL,
  "name" text NOT NULL,
  "description" text DEFAULT ''::text NOT NULL,
  "price_usd" numeric(20,8) DEFAULT 0,
  "price_syp" numeric(18,2) DEFAULT 0,
  "is_active" boolean DEFAULT true NOT NULL,
  "sort_order" integer DEFAULT 100 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "catalog_group" text,
  "catalog_visible" boolean DEFAULT false NOT NULL,
  "markup_percent" numeric(6,3) DEFAULT 4.000 NOT NULL
);
COMMENT ON TABLE public."products" IS 'Baran Game product catalogue. Client users can read active products only; all writes are server-admin controlled.';
CREATE TABLE public."profiles" (
  "id" uuid NOT NULL,
  "full_name" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "phone" text,
  "member_code" text DEFAULT ('BG-'::text || lpad((nextval('baran_member_number_seq'::regclass))::text, 6, '0'::text)) NOT NULL
);
CREATE TABLE public."store_announcements" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "body" text NOT NULL,
  "status" text DEFAULT 'draft'::text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "published_at" timestamp with time zone,
  "notification_count" integer DEFAULT 0 NOT NULL
);
CREATE TABLE public."store_campaigns" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT ''::text NOT NULL,
  "badge_text" text DEFAULT 'عرض'::text NOT NULL,
  "product_codes" text[] DEFAULT '{}'::text[] NOT NULL,
  "starts_at" timestamp with time zone,
  "ends_at" timestamp with time zone,
  "status" text DEFAULT 'draft'::text NOT NULL,
  "coupon_id" uuid,
  "priority" integer DEFAULT 100 NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."store_campaigns" IS 'Published product-linked store campaigns; public can read active published campaigns only.';
CREATE TABLE public."store_coupons" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT ''::text NOT NULL,
  "discount_type" text NOT NULL,
  "discount_value" numeric(12,2) NOT NULL,
  "currency" text,
  "product_codes" text[] DEFAULT '{}'::text[] NOT NULL,
  "min_order_amount" numeric(12,2) DEFAULT 0 NOT NULL,
  "starts_at" timestamp with time zone,
  "ends_at" timestamp with time zone,
  "max_redemptions" integer,
  "per_user_limit" integer DEFAULT 1 NOT NULL,
  "redeemed_count" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT false NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
COMMENT ON TABLE public."store_coupons" IS 'Baran Game coupons. Redemption must be validated and recorded server-side only.';
CREATE TABLE public."store_settings" (
  "id" text NOT NULL,
  "exchange_rate" numeric(18,4) NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" uuid,
  "market_exchange_rate" numeric(20,6) DEFAULT 15300 NOT NULL,
  "fx_buffer_percent" numeric(6,3) DEFAULT 2 NOT NULL,
  "product_markup_percent" numeric(6,3) DEFAULT 3 NOT NULL,
  "pricing_updated_at" timestamp with time zone,
  "pricing_updated_by" uuid
);
CREATE TABLE public."storefront_categories" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "parent_id" uuid,
  "sort_order" integer DEFAULT 100 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."supplier_products" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "supplier_id" uuid NOT NULL,
  "product_id" uuid NOT NULL,
  "supplier_sku" text,
  "unit_cost" numeric(20,8) NOT NULL,
  "currency" text NOT NULL,
  "is_preferred" boolean DEFAULT false NOT NULL,
  "lead_time_hours" integer,
  "notes" text DEFAULT ''::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "input_schema" jsonb DEFAULT '[]'::jsonb NOT NULL
);
CREATE TABLE public."suppliers" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "contact_name" text,
  "contact_phone" text,
  "contact_email" text,
  "notes" text DEFAULT ''::text NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."wallet_transactions" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "amount" numeric(20,8) NOT NULL,
  "currency" text NOT NULL,
  "transaction_type" text NOT NULL,
  "description" text,
  "created_at" timestamp with time zone DEFAULT now(),
  "order_id" uuid,
  "deposit_request_id" uuid,
  "baro_manual_order_id" uuid
);
CREATE TABLE public."wallet_transfers" (
  "id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "recipient_id" uuid NOT NULL,
  "amount" numeric(20,2) NOT NULL,
  "currency" text NOT NULL,
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE public."wallets" (
  "user_id" uuid NOT NULL,
  "balance_usd" numeric(20,8) DEFAULT 0 NOT NULL,
  "balance_syp" numeric(14,2) DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now()
);

ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_action_check" CHECK (action = 'password_reset_sent'::text);
ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_pkey" PRIMARY KEY (id);
ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_verification_notes_check" CHECK (char_length(btrim(verification_notes)) >= 30);
ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_verified_facts_check" CHECK (cardinality(verified_facts) >= 2);
ALTER TABLE public."admin_audit_log" ADD CONSTRAINT "admin_audit_log_action_check" CHECK (char_length(btrim(action)) >= 2 AND char_length(btrim(action)) <= 100);
ALTER TABLE public."admin_audit_log" ADD CONSTRAINT "admin_audit_log_entity_type_check" CHECK (char_length(btrim(entity_type)) >= 2 AND char_length(btrim(entity_type)) <= 80);
ALTER TABLE public."admin_audit_log" ADD CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY (id);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_cost_amount_check" CHECK (cost_amount >= 0::numeric);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_entry_type_check" CHECK (entry_type = ANY (ARRAY['capital'::text, 'sale'::text, 'expense'::text, 'deposit'::text]));
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_pkey" PRIMARY KEY (id);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_quantity_check" CHECK (quantity > 0);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_title_check" CHECK (length(btrim(title)) >= 2 AND length(btrim(title)) <= 160);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_sale_fields" CHECK (entry_type = 'sale'::text AND product_name IS NOT NULL AND length(btrim(product_name)) >= 1 AND length(btrim(product_name)) <= 160 AND unit_sale_price IS NOT NULL AND unit_sale_price > 0::numeric AND unit_cost_price IS NOT NULL AND unit_cost_price >= 0::numeric AND (currency = 'USD'::text AND amount = round(quantity::numeric * unit_sale_price, 8) AND cost_amount = round(quantity::numeric * unit_cost_price, 8) OR currency = 'SYP'::text AND amount = round(quantity::numeric * unit_sale_price, 2) AND cost_amount = round(quantity::numeric * unit_cost_price, 2)) OR (entry_type = ANY (ARRAY['capital'::text, 'expense'::text, 'deposit'::text])) AND product_name IS NULL AND quantity = 1 AND unit_sale_price IS NULL AND unit_cost_price IS NULL AND cost_amount = 0::numeric);
ALTER TABLE public."admin_treasury_entries" ADD CONSTRAINT "admin_treasury_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."admin_treasury_entries" ADD CONSTRAINT "admin_treasury_entries_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."admin_treasury_entries" ADD CONSTRAINT "admin_treasury_entries_entry_type_check" CHECK (entry_type = ANY (ARRAY['opening_balance'::text, 'capital_in'::text, 'capital_out'::text, 'cash_in'::text, 'cash_out'::text, 'transfer_in'::text, 'transfer_out'::text, 'correction_in'::text, 'correction_out'::text]));
ALTER TABLE public."admin_treasury_entries" ADD CONSTRAINT "admin_treasury_entries_pkey" PRIMARY KEY (id);
ALTER TABLE public."admin_treasury_entries" ADD CONSTRAINT "admin_treasury_entries_title_check" CHECK (length(btrim(title)) >= 2 AND length(btrim(title)) <= 160);
ALTER TABLE public."admin_users" ADD CONSTRAINT "admin_users_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_currency_check" CHECK (currency = ANY (ARRAY['SYP'::text, 'USD'::text]));
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_idempotency_key_key" UNIQUE (idempotency_key);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_pkey" PRIMARY KEY (id);
ALTER TABLE public."ai_usage_events" ADD CONSTRAINT "ai_usage_events_input_tokens_check" CHECK (input_tokens >= 0);
ALTER TABLE public."ai_usage_events" ADD CONSTRAINT "ai_usage_events_output_tokens_check" CHECK (output_tokens >= 0);
ALTER TABLE public."ai_usage_events" ADD CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."ai_usage_events" ADD CONSTRAINT "ai_usage_events_total_tokens_check" CHECK (total_tokens >= 0);
ALTER TABLE public."ai_usage_events" ADD CONSTRAINT "ai_usage_events_usage_status_check" CHECK (usage_status = ANY (ARRAY['attempted'::text, 'succeeded'::text, 'failed'::text]));
ALTER TABLE public."baran_admin_chat_presence" ADD CONSTRAINT "baran_admin_chat_presence_pkey" PRIMARY KEY (admin_user_id);
ALTER TABLE public."baran_admin_memory" ADD CONSTRAINT "baran_admin_memory_content_check" CHECK (char_length(content) >= 5 AND char_length(content) <= 1200);
ALTER TABLE public."baran_admin_memory" ADD CONSTRAINT "baran_admin_memory_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_moderator_note_length_check" CHECK (moderator_note IS NULL OR char_length(moderator_note) <= 1000);
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_priority_check" CHECK (priority = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]));
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_status_check" CHECK (status = ANY (ARRAY['new'::text, 'in_review'::text, 'in_progress'::text, 'blocked'::text, 'completed'::text]));
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_task_code_key" UNIQUE (task_code);
ALTER TABLE public."baran_auto_support_queue" ADD CONSTRAINT "baran_auto_support_queue_attempts_check" CHECK (attempts >= 0);
ALTER TABLE public."baran_auto_support_queue" ADD CONSTRAINT "baran_auto_support_queue_feedback_id_key" UNIQUE (feedback_id);
ALTER TABLE public."baran_auto_support_queue" ADD CONSTRAINT "baran_auto_support_queue_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_auto_support_queue" ADD CONSTRAINT "baran_auto_support_queue_state_check" CHECK (state = ANY (ARRAY['queued'::text, 'processing'::text, 'sent'::text, 'needs_admin'::text, 'failed'::text]));
ALTER TABLE public."baran_club_controls" ADD CONSTRAINT "baran_club_controls_id_check" CHECK (id = 1);
ALTER TABLE public."baran_club_controls" ADD CONSTRAINT "baran_club_controls_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_club_controls" ADD CONSTRAINT "baran_club_points_require_club" CHECK (points_enabled = false OR club_enabled = true);
ALTER TABLE public."baran_customer_chat_presence" ADD CONSTRAINT "baran_customer_chat_presence_pkey" PRIMARY KEY (customer_user_id);
ALTER TABLE public."baran_direct_conversations" ADD CONSTRAINT "baran_direct_conversations_customer_id_key" UNIQUE (customer_id);
ALTER TABLE public."baran_direct_conversations" ADD CONSTRAINT "baran_direct_conversations_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_direct_messages" ADD CONSTRAINT "baran_direct_messages_message_check" CHECK (char_length(btrim(message)) >= 1 AND char_length(btrim(message)) <= 2000);
ALTER TABLE public."baran_direct_messages" ADD CONSTRAINT "baran_direct_messages_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_direct_messages" ADD CONSTRAINT "baran_direct_messages_sender_role_check" CHECK (sender_role = ANY (ARRAY['admin'::text, 'customer'::text]));
ALTER TABLE public."baran_guest_support_messages" ADD CONSTRAINT "baran_guest_support_messages_message_check" CHECK (char_length(message) >= 1 AND char_length(message) <= 5000);
ALTER TABLE public."baran_guest_support_messages" ADD CONSTRAINT "baran_guest_support_messages_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_guest_support_messages" ADD CONSTRAINT "baran_guest_support_messages_sender_role_check" CHECK (sender_role = ANY (ARRAY['guest'::text, 'admin'::text, 'assistant'::text]));
ALTER TABLE public."baran_guest_support_tickets" ADD CONSTRAINT "baran_guest_support_tickets_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_guest_support_tickets" ADD CONSTRAINT "baran_guest_support_tickets_priority_check" CHECK (priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'urgent'::text]));
ALTER TABLE public."baran_guest_support_tickets" ADD CONSTRAINT "baran_guest_support_tickets_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'answered'::text, 'closed'::text]));
ALTER TABLE public."baran_guest_support_tickets" ADD CONSTRAINT "baran_guest_support_tickets_ticket_code_key" UNIQUE (ticket_code);
ALTER TABLE public."baran_homscard_audit_items" ADD CONSTRAINT "baran_homscard_audit_items_page_status_check" CHECK (page_status = ANY (ARRAY['not_checked'::text, 'success'::text, 'failed'::text]));
ALTER TABLE public."baran_homscard_audit_items" ADD CONSTRAINT "baran_homscard_audit_items_pkey" PRIMARY KEY (run_id, product_id);
ALTER TABLE public."baran_homscard_audit_items" ADD CONSTRAINT "baran_homscard_audit_items_product_id_check" CHECK (product_id ~ '^[0-9]{1,10}$'::text);
ALTER TABLE public."baran_homscard_audit_runs" ADD CONSTRAINT "baran_homscard_audit_runs_catalog_count_check" CHECK (catalog_count >= 0 AND catalog_count <= 10000);
ALTER TABLE public."baran_homscard_audit_runs" ADD CONSTRAINT "baran_homscard_audit_runs_pkey" PRIMARY KEY (run_id);
ALTER TABLE public."baran_homscard_catalog_cache" ADD CONSTRAINT "baran_homscard_catalog_cache_pkey" PRIMARY KEY (product_id);
ALTER TABLE public."baran_homscard_catalog_cache" ADD CONSTRAINT "baran_homscard_catalog_cache_product_id_check" CHECK (product_id ~ '^[0-9]{1,10}$'::text);
ALTER TABLE public."baran_homscard_catalog_change_events" ADD CONSTRAINT "baran_homscard_catalog_change_events_event_type_check" CHECK (event_type = ANY (ARRAY['product_added'::text, 'product_removed'::text, 'product_returned'::text, 'supplier_price_changed'::text, 'availability_changed'::text, 'product_details_changed'::text, 'mapped_supplier_cost_updated'::text]));
ALTER TABLE public."baran_homscard_catalog_change_events" ADD CONSTRAINT "baran_homscard_catalog_change_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_added_count_check" CHECK (added_count >= 0);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_changed_count_check" CHECK (changed_count >= 0);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_duration_ms_check" CHECK (duration_ms IS NULL OR duration_ms >= 0);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_product_count_check" CHECK (product_count >= 0);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_removed_count_check" CHECK (removed_count >= 0);
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_source_check" CHECK (source = ANY (ARRAY['cron'::text, 'admin'::text]));
ALTER TABLE public."baran_homscard_catalog_sync_runs" ADD CONSTRAINT "baran_homscard_catalog_sync_runs_status_check" CHECK (status = ANY (ARRAY['running'::text, 'success'::text, 'failed'::text]));
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_classification_status_check" CHECK (classification_status = ANY (ARRAY['classified'::text, 'unclassified'::text]));
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_pkey" PRIMARY KEY (supplier_id, supplier_sku);
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_supplier_availability_check" CHECK (supplier_availability = ANY (ARRAY['available'::text, 'unavailable'::text, 'unknown'::text]));
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_supplier_sku_check" CHECK (supplier_sku ~ '^[0-9]{1,10}$'::text);
ALTER TABLE public."baran_notification_preferences" ADD CONSTRAINT "baran_notification_preferences_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."baran_notification_preferences" ADD CONSTRAINT "baran_notification_preferences_timezone_check" CHECK (char_length(timezone) >= 1 AND char_length(timezone) <= 80);
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_audience_check" CHECK (audience = ANY (ARRAY['customer'::text, 'admin'::text]));
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_body_check" CHECK (char_length(body) >= 1 AND char_length(body) <= 500);
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_kind_check" CHECK (kind = ANY (ARRAY['deposit_new'::text, 'deposit_status'::text, 'support_new'::text, 'support_update'::text, 'order_status'::text, 'order_new'::text, 'admin_monitor'::text, 'wallet_transfer'::text, 'wallet_deposit'::text, 'store_announcement'::text, 'customer_registered'::text, 'order_failed'::text]));
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_title_check" CHECK (char_length(title) >= 2 AND char_length(title) <= 120);
ALTER TABLE public."baran_push_delivery_logs" ADD CONSTRAINT "baran_push_delivery_logs_attempt_count_check" CHECK (attempt_count >= 0);
ALTER TABLE public."baran_push_delivery_logs" ADD CONSTRAINT "baran_push_delivery_logs_notification_id_subscription_id_key" UNIQUE (notification_id, subscription_id);
ALTER TABLE public."baran_push_delivery_logs" ADD CONSTRAINT "baran_push_delivery_logs_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_push_delivery_logs" ADD CONSTRAINT "baran_push_delivery_logs_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'processing'::text, 'sent'::text, 'failed'::text, 'expired'::text]));
ALTER TABLE public."baran_push_subscriptions" ADD CONSTRAINT "baran_push_subscriptions_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_push_subscriptions" ADD CONSTRAINT "baran_push_subscriptions_user_endpoint_key" UNIQUE (user_id, endpoint);
ALTER TABLE public."baran_staff_roles" ADD CONSTRAINT "baran_staff_roles_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."baran_staff_roles" ADD CONSTRAINT "baran_staff_roles_role_check" CHECK (role = 'moderator'::text);
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_attachment_metadata_check" CHECK (attachment_path IS NULL AND attachment_name IS NULL AND attachment_mime IS NULL AND attachment_size IS NULL OR attachment_path IS NOT NULL AND attachment_name IS NOT NULL AND attachment_mime IS NOT NULL AND attachment_size IS NOT NULL);
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_attachment_size_check" CHECK (attachment_size IS NULL OR attachment_size >= 1 AND attachment_size <= 10485760);
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_message_check" CHECK (char_length(btrim(message)) >= 1 AND char_length(btrim(message)) <= 2000);
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_message_type_check" CHECK (message_type = ANY (ARRAY['message'::text, 'ticket_opened'::text, 'system'::text]));
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_pkey" PRIMARY KEY (id);
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_sender_role_check" CHECK (sender_role = ANY (ARRAY['customer'::text, 'admin'::text, 'assistant'::text]));
ALTER TABLE public."baran_visitor_events" ADD CONSTRAINT "baran_visitor_events_device_type_check" CHECK (device_type = ANY (ARRAY['mobile'::text, 'tablet'::text, 'desktop'::text, 'other'::text]));
ALTER TABLE public."baran_visitor_events" ADD CONSTRAINT "baran_visitor_events_page_path_check" CHECK (char_length(page_path) >= 1 AND char_length(page_path) <= 180);
ALTER TABLE public."baran_visitor_events" ADD CONSTRAINT "baran_visitor_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_backup_snapshots" ADD CONSTRAINT "baro_manual_backup_snapshots_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_idempotency_key_check" CHECK (char_length(btrim(idempotency_key)) >= 8 AND char_length(btrim(idempotency_key)) <= 160);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_idempotency_key_key" UNIQUE (idempotency_key);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_payment_method_check" CHECK (payment_method = ANY (ARRAY['sham_cash'::text, 'cash'::text, 'other'::text]));
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_product_name_check" CHECK (char_length(btrim(product_name)) >= 2 AND char_length(btrim(product_name)) <= 160);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_sale_amount_check" CHECK (sale_amount > 0::numeric);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_sale_currency_check" CHECK (sale_currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_sale_exchange_rate_check" CHECK (sale_exchange_rate > 0::numeric);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_sale_usd_equivalent_check" CHECK (sale_usd_equivalent > 0::numeric);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_supplier_cost_amount_check" CHECK (supplier_cost_amount > 0::numeric);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_supplier_cost_currency_check" CHECK (supplier_cost_currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_supplier_cost_exchange_rate_check" CHECK (supplier_cost_exchange_rate > 0::numeric);
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_supplier_cost_usd_equivalent_check" CHECK (supplier_cost_usd_equivalent > 0::numeric);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_check" CHECK (currency <> 'SYP'::text OR entry_type = 'opening_balance'::text OR exchange_rate IS NOT NULL AND exchange_rate > 0::numeric);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_entry_type_check" CHECK (entry_type = ANY (ARRAY['sale_received'::text, 'supplier_cost'::text, 'expense'::text, 'commission'::text, 'refund'::text, 'adjustment'::text, 'reversal'::text, 'opening_balance'::text]));
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_idempotency_key_key" UNIQUE (idempotency_key);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_status_check" CHECK (status = ANY (ARRAY['posted'::text, 'pending'::text, 'void'::text]));
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_title_check" CHECK (char_length(btrim(title)) >= 2 AND char_length(btrim(title)) <= 140);
ALTER TABLE public."baro_manual_product_price_history" ADD CONSTRAINT "baro_manual_product_price_history_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_default_currency_check" CHECK (default_currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_id_check" CHECK (id = 'main'::text);
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_margin_check" CHECK (low_margin_percent >= 0::numeric AND low_margin_percent <= 100::numeric);
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_rate_check" CHECK (usd_syp_rate IS NULL OR usd_syp_rate > 0::numeric);
ALTER TABLE public."baro_manual_supplier_events" ADD CONSTRAINT "baro_manual_supplier_events_event_type_check" CHECK (event_type = ANY (ARRAY['delay'::text, 'issue'::text, 'rating'::text, 'note'::text]));
ALTER TABLE public."baro_manual_supplier_events" ADD CONSTRAINT "baro_manual_supplier_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_supplier_events" ADD CONSTRAINT "baro_manual_supplier_events_rating_check" CHECK (rating IS NULL OR rating >= 1 AND rating <= 5);
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_lead_time_hours_check" CHECK (lead_time_hours IS NULL OR lead_time_hours >= 0);
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_supplier_id_product_code_key" UNIQUE (supplier_id, product_code);
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_unit_cost_check" CHECK (unit_cost >= 0::numeric);
ALTER TABLE public."baro_manual_suppliers" ADD CONSTRAINT "baro_manual_suppliers_name_check" CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 120);
ALTER TABLE public."baro_manual_suppliers" ADD CONSTRAINT "baro_manual_suppliers_pkey" PRIMARY KEY (id);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_exchange_rate_snapshot_check" CHECK (exchange_rate_snapshot > 0::numeric);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_pkey" PRIMARY KEY (order_id);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_status_check" CHECK (status = ANY (ARRAY['reserved'::text, 'captured'::text, 'refunded'::text]));
ALTER TABLE public."baro_staff_permissions" ADD CONSTRAINT "baro_staff_permissions_permission_key_check" CHECK (permission_key = ANY (ARRAY['view'::text, 'catalog'::text, 'orders'::text, 'finance'::text, 'suppliers'::text, 'settings'::text, 'staff'::text, 'audit'::text]));
ALTER TABLE public."baro_staff_permissions" ADD CONSTRAINT "baro_staff_permissions_pkey" PRIMARY KEY (user_id, permission_key);
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_order_unique" UNIQUE (coupon_id, order_id);
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_discount_amount_check" CHECK (discount_amount > 0::numeric);
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_one_coupon_per_order" UNIQUE (order_id);
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY (id);
ALTER TABLE public."customer_account_controls" ADD CONSTRAINT "customer_account_controls_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."customer_account_controls" ADD CONSTRAINT "customer_account_controls_reason_len" CHECK (reason IS NULL OR char_length(reason) <= 500);
ALTER TABLE public."customer_account_controls" ADD CONSTRAINT "customer_account_controls_status_check" CHECK (status = ANY (ARRAY['active'::text, 'banned'::text]));
ALTER TABLE public."customer_admin_notes" ADD CONSTRAINT "customer_admin_notes_note_length" CHECK (char_length(note) <= 1000);
ALTER TABLE public."customer_admin_notes" ADD CONSTRAINT "customer_admin_notes_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."customer_auth_attempts" ADD CONSTRAINT "customer_auth_attempts_identifier_hash_check" CHECK (identifier_hash ~ '^[0-9a-f]{64}$'::text);
ALTER TABLE public."customer_auth_attempts" ADD CONSTRAINT "customer_auth_attempts_ip_hash_check" CHECK (ip_hash ~ '^[0-9a-f]{64}$'::text);
ALTER TABLE public."customer_auth_attempts" ADD CONSTRAINT "customer_auth_attempts_pkey" PRIMARY KEY (id);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_feedback_type_check" CHECK (feedback_type = ANY (ARRAY['review'::text, 'suggestion'::text, 'support'::text]));
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_message_length" CHECK (char_length(btrim(message)) >= 10 AND char_length(btrim(message)) <= 2000);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_pkey" PRIMARY KEY (id);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_priority_check" CHECK (priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'urgent'::text]));
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_reply_length" CHECK (admin_reply IS NULL OR char_length(admin_reply) <= 2000);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'approved'::text, 'rejected'::text, 'completed'::text]));
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_subject_length" CHECK (subject IS NULL OR char_length(btrim(subject)) >= 3 AND char_length(btrim(subject)) <= 120);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_type_fields" CHECK (feedback_type = 'review'::text AND rating IS NOT NULL AND rating >= 1 AND rating <= 5 AND order_id IS NOT NULL AND (subject IS NULL OR char_length(btrim(subject)) <= 120) OR (feedback_type = ANY (ARRAY['suggestion'::text, 'support'::text])) AND rating IS NULL AND order_id IS NULL AND subject IS NOT NULL);
ALTER TABLE public."customer_loyalty" ADD CONSTRAINT "customer_loyalty_lifetime_earned_check" CHECK (lifetime_earned >= 0);
ALTER TABLE public."customer_loyalty" ADD CONSTRAINT "customer_loyalty_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."customer_loyalty" ADD CONSTRAINT "customer_loyalty_points_balance_check" CHECK (points_balance >= 0);
ALTER TABLE public."customer_presence" ADD CONSTRAINT "customer_presence_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_pkey" PRIMARY KEY (id);
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_referred_user_id_key" UNIQUE (referred_user_id);
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_reward_points_check" CHECK (reward_points >= 0);
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'qualified'::text, 'rewarded'::text, 'rejected'::text]));
ALTER TABLE public."customer_security_events" ADD CONSTRAINT "customer_security_events_event_type_check" CHECK (char_length(event_type) >= 2 AND char_length(event_type) <= 80);
ALTER TABLE public."customer_security_events" ADD CONSTRAINT "customer_security_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."customer_security_events" ADD CONSTRAINT "customer_security_events_severity_check" CHECK (severity = ANY (ARRAY['info'::text, 'warning'::text, 'critical'::text]));
ALTER TABLE public."customer_vip_tags" ADD CONSTRAINT "customer_vip_tags_pkey" PRIMARY KEY (user_id);
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_payment_method_check" CHECK (payment_method = 'sham_cash'::text);
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_pkey" PRIMARY KEY (id);
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_receipt_path_owner_check" CHECK (receipt_path IS NULL OR receipt_path ~ (('^'::text || user_id::text) || '/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'::text));
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_request_source_check" CHECK (request_source = ANY (ARRAY['customer'::text, 'owner_wallet'::text]));
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]));
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_transfer_reference_check" CHECK (length(btrim(transfer_reference)) >= 3 AND length(btrim(transfer_reference)) <= 120);
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_buy_new_check" CHECK (buy_new > 0::numeric);
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_buy_old_check" CHECK (buy_old > 0::numeric);
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_pkey" PRIMARY KEY (id);
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_provider_check" CHECK (provider = ANY (ARRAY['Liraty'::text, 'LiraScope'::text]));
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_sell_new_check" CHECK (sell_new > 0::numeric);
ALTER TABLE public."fx_rate_snapshots" ADD CONSTRAINT "fx_rate_snapshots_sell_old_check" CHECK (sell_old > 0::numeric);
ALTER TABLE public."fx_rate_state" ADD CONSTRAINT "fx_rate_state_id_check" CHECK (id = 'main'::text);
ALTER TABLE public."fx_rate_state" ADD CONSTRAINT "fx_rate_state_pkey" PRIMARY KEY (id);
ALTER TABLE public."fx_rate_state" ADD CONSTRAINT "fx_rate_state_status_check" CHECK (status = ANY (ARRAY['waiting'::text, 'success'::text, 'source_disagreement'::text, 'source_unavailable'::text, 'stale'::text, 'disabled'::text, 'rate_decrease_pending'::text]));
ALTER TABLE public."leo_manual_order_events" ADD CONSTRAINT "leo_manual_order_events_event_type_check" CHECK (char_length(btrim(event_type)) >= 2 AND char_length(btrim(event_type)) <= 80);
ALTER TABLE public."leo_manual_order_events" ADD CONSTRAINT "leo_manual_order_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_check" CHECK (status <> 'completed'::text OR supplier_cost_usd IS NOT NULL AND supplier_cost_usd > 0::numeric AND (supplier_reference IS NOT NULL AND char_length(btrim(supplier_reference)) >= 2 OR exception_reason IS NOT NULL AND char_length(btrim(exception_reason)) >= 5));
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_customer_message_check" CHECK (char_length(customer_message) <= 500);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_customer_note_check" CHECK (char_length(customer_note) <= 500);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_customer_price_syp_check" CHECK (customer_price_syp IS NULL OR customer_price_syp >= 0::numeric);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_customer_price_usd_check" CHECK (customer_price_usd IS NULL OR customer_price_usd >= 0::numeric);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_internal_notes_check" CHECK (char_length(internal_notes) <= 2000);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_payment_status_check" CHECK (payment_status = ANY (ARRAY['awaiting_quote'::text, 'awaiting_payment'::text, 'verified'::text, 'failed'::text]));
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_pkey" PRIMARY KEY (id);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_player_id_check" CHECK (char_length(btrim(player_id)) >= 3 AND char_length(btrim(player_id)) <= 80);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_quantity_check" CHECK (quantity >= 1 AND quantity <= 1000000);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'awaiting_payment'::text, 'paid'::text, 'in_progress'::text, 'awaiting_admin_confirmation'::text, 'completed'::text, 'failed'::text, 'needs_review'::text, 'cancelled'::text]));
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_supplier_cost_usd_check" CHECK (supplier_cost_usd IS NULL OR supplier_cost_usd >= 0::numeric);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_wallet_charge_mode_check" CHECK (wallet_charge_mode = ANY (ARRAY['legacy_reserved'::text, 'wallet_on_completion'::text]));
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_admin_notes_check" CHECK (char_length(admin_notes) <= 1000);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_category_id_check" CHECK (category_id = ANY (ARRAY['pubg'::text, 'freefire'::text, 'jawaker'::text]));
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_pkey" PRIMARY KEY (product_code);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_product_code_check" CHECK (product_code ~ '^LEO_[A-Z0-9_]{3,56}$'::text);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_product_name_check" CHECK (char_length(btrim(product_name)) >= 2 AND char_length(btrim(product_name)) <= 160);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_purchase_requires_both_prices" CHECK (purchase_enabled = false OR COALESCE(sale_price_usd, 0::numeric) > 0::numeric AND COALESCE(sale_price_syp, 0::numeric) > 0::numeric);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_purchase_requires_sale_price" CHECK (purchase_enabled = false OR COALESCE(sale_price_usd, 0::numeric) > 0::numeric OR COALESCE(sale_price_syp, 0::numeric) > 0::numeric);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_purchase_requires_visible" CHECK (purchase_enabled = false OR catalog_visible = true);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_reference_cost_usd_check" CHECK (reference_cost_usd IS NULL OR reference_cost_usd >= 0::numeric);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_sale_price_syp_check" CHECK (sale_price_syp IS NULL OR sale_price_syp >= 0::numeric);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_sale_price_usd_check" CHECK (sale_price_usd IS NULL OR sale_price_usd >= 0::numeric);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_supplier_cost_usd_check" CHECK (supplier_cost_usd IS NULL OR supplier_cost_usd >= 0::numeric);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupon_redeem_consistency" CHECK (status = 'redeemed'::text AND redeemed_at IS NOT NULL AND redeemed_order_id IS NOT NULL AND redeemed_order_type IS NOT NULL AND (redeemed_order_type = ANY (ARRAY['baro_manual'::text, 'automatic'::text])) OR status = 'reserved'::text AND redeemed_at IS NULL AND redeemed_order_id IS NOT NULL AND redeemed_order_type = 'baro_manual'::text OR (status = ANY (ARRAY['active'::text, 'cancelled'::text])) AND redeemed_at IS NULL AND redeemed_order_id IS NULL AND redeemed_order_type IS NULL);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_code_key" UNIQUE (code);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_discount_amount_usd_check" CHECK (discount_amount_usd = 1.00);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_pkey" PRIMARY KEY (id);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_points_spent_check" CHECK (points_spent = 1000);
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_status_check" CHECK (status = ANY (ARRAY['active'::text, 'reserved'::text, 'redeemed'::text, 'cancelled'::text]));
ALTER TABLE public."loyalty_tiers" ADD CONSTRAINT "loyalty_tiers_min_lifetime_points_check" CHECK (min_lifetime_points >= 0);
ALTER TABLE public."loyalty_tiers" ADD CONSTRAINT "loyalty_tiers_min_lifetime_points_key" UNIQUE (min_lifetime_points);
ALTER TABLE public."loyalty_tiers" ADD CONSTRAINT "loyalty_tiers_pkey" PRIMARY KEY (tier_code);
ALTER TABLE public."loyalty_tiers" ADD CONSTRAINT "loyalty_tiers_sort_order_key" UNIQUE (sort_order);
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_description_check" CHECK (char_length(btrim(description)) >= 2 AND char_length(btrim(description)) <= 300);
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_pkey" PRIMARY KEY (id);
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_points_check" CHECK (points > 0);
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_transaction_type_check" CHECK (transaction_type = ANY (ARRAY['earn'::text, 'redeem'::text, 'adjust'::text]));
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_dispatch_attempt_count_check" CHECK (dispatch_attempt_count >= 0);
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_dispatch_state_check" CHECK (dispatch_state = ANY (ARRAY['not_queued'::text, 'queued'::text, 'sending'::text, 'awaiting_result'::text, 'succeeded'::text, 'failed'::text, 'refunded'::text, 'manual_review'::text]));
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_internal_notes_check" CHECK (char_length(internal_notes) <= 2000);
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_pkey" PRIMARY KEY (order_id);
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_refund_status_check" CHECK (refund_status = ANY (ARRAY['not_required'::text, 'pending'::text, 'completed'::text, 'blocked'::text]));
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_cost_currency_valid" CHECK (supplier_cost_currency IS NULL OR (supplier_cost_currency = ANY (ARRAY['USD'::text, 'SYP'::text])));
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_cost_exchange_rate_positive" CHECK (supplier_cost_exchange_rate IS NULL OR supplier_cost_exchange_rate > 0::numeric);
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_status_check" CHECK (supplier_status = ANY (ARRAY['not_sent'::text, 'sent'::text, 'accepted'::text, 'processing'::text, 'completed'::text, 'failed'::text]));
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_total_cost_nonnegative" CHECK (supplier_total_cost IS NULL OR supplier_total_cost >= 0::numeric);
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_unit_cost_nonnegative" CHECK (supplier_unit_cost IS NULL OR supplier_unit_cost >= 0::numeric);
ALTER TABLE public."order_status_events" ADD CONSTRAINT "order_status_events_customer_message_check" CHECK (char_length(customer_message) <= 500);
ALTER TABLE public."order_status_events" ADD CONSTRAINT "order_status_events_pkey" PRIMARY KEY (id);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_exchange_rate_check" CHECK (exchange_rate IS NULL OR exchange_rate > 0::numeric);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_payment_currency_check" CHECK (payment_currency IS NULL OR (payment_currency = ANY (ARRAY['USD'::text, 'SYP'::text])));
ALTER TABLE public."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY (id);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_quantity_check" CHECK (quantity > 0);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_total_price_syp_check" CHECK (total_price_syp IS NULL OR total_price_syp >= 0::numeric);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_total_price_usd_check" CHECK (total_price_usd IS NULL OR total_price_usd >= 0::numeric);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_unit_price_syp_check" CHECK (unit_price_syp IS NULL OR unit_price_syp >= 0::numeric);
ALTER TABLE public."orders" ADD CONSTRAINT "orders_unit_price_usd_check" CHECK (unit_price_usd IS NULL OR unit_price_usd >= 0::numeric);
ALTER TABLE public."product_storefront_placements" ADD CONSTRAINT "product_storefront_placements_pkey" PRIMARY KEY (product_id);
ALTER TABLE public."products" ADD CONSTRAINT "products_category_check" CHECK (category = ANY (ARRAY['game'::text, 'ai'::text, 'vpn'::text, 'gift_card'::text, 'app'::text, 'subscription'::text, 'wallet'::text, 'telecom'::text]));
ALTER TABLE public."products" ADD CONSTRAINT "products_code_format" CHECK (product_code ~ '^[A-Z0-9][A-Z0-9_-]{1,59}$'::text);
ALTER TABLE public."products" ADD CONSTRAINT "products_description_check" CHECK (char_length(description) <= 500);
ALTER TABLE public."products" ADD CONSTRAINT "products_markup_percent_range" CHECK (markup_percent >= 0::numeric AND markup_percent <= 100::numeric);
ALTER TABLE public."products" ADD CONSTRAINT "products_name_check" CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 120);
ALTER TABLE public."products" ADD CONSTRAINT "products_pkey" PRIMARY KEY (id);
ALTER TABLE public."products" ADD CONSTRAINT "products_price_syp_check" CHECK (price_syp >= 0::numeric);
ALTER TABLE public."products" ADD CONSTRAINT "products_price_usd_check" CHECK (price_usd >= 0::numeric);
ALTER TABLE public."products" ADD CONSTRAINT "products_product_code_key" UNIQUE (product_code);
ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_full_name_length" CHECK (full_name IS NULL OR char_length(btrim(full_name)) >= 2 AND char_length(btrim(full_name)) <= 80);
ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_phone_length" CHECK (phone IS NULL OR char_length(btrim(phone)) >= 6 AND char_length(btrim(phone)) <= 30);
ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_pkey" PRIMARY KEY (id);
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_body_check" CHECK (char_length(body) >= 1 AND char_length(body) <= 500);
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_kind_check" CHECK (kind = ANY (ARRAY['maintenance'::text, 'service_notice'::text, 'service_restored'::text]));
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_notification_count_check" CHECK (notification_count >= 0);
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_pkey" PRIMARY KEY (id);
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'published'::text]));
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_title_check" CHECK (char_length(title) >= 2 AND char_length(title) <= 120);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_badge_text_check" CHECK (char_length(badge_text) <= 40);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_dates_valid" CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_description_check" CHECK (char_length(description) <= 500);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_pkey" PRIMARY KEY (id);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'published'::text, 'paused'::text, 'ended'::text]));
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_title_check" CHECK (char_length(btrim(title)) >= 2 AND char_length(btrim(title)) <= 120);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_code_format" CHECK (code = upper(btrim(code)) AND code ~ '^[A-Z0-9_-]{3,40}$'::text);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_currency_check" CHECK (currency IS NULL OR (currency = ANY (ARRAY['USD'::text, 'SYP'::text])));
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_dates_valid" CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_description_check" CHECK (char_length(description) <= 500);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_discount_type_check" CHECK (discount_type = ANY (ARRAY['percent'::text, 'fixed'::text]));
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_discount_valid" CHECK (discount_type = 'percent'::text AND discount_value <= 100::numeric AND currency IS NULL OR discount_type = 'fixed'::text AND (currency = ANY (ARRAY['USD'::text, 'SYP'::text])));
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_discount_value_check" CHECK (discount_value > 0::numeric);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_max_redemptions_check" CHECK (max_redemptions IS NULL OR max_redemptions > 0);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_min_order_amount_check" CHECK (min_order_amount >= 0::numeric);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_per_user_limit_check" CHECK (per_user_limit > 0);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_pkey" PRIMARY KEY (id);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_redeemed_count_check" CHECK (redeemed_count >= 0);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_title_check" CHECK (char_length(btrim(title)) >= 2 AND char_length(btrim(title)) <= 120);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_exchange_rate_check" CHECK (exchange_rate > 0::numeric);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_fx_buffer_percent_check" CHECK (fx_buffer_percent >= 0::numeric AND fx_buffer_percent <= 25::numeric);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_id_check" CHECK (id = 'main'::text);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_market_exchange_rate_check" CHECK (market_exchange_rate > 0::numeric AND market_exchange_rate <= 100000000::numeric);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_pkey" PRIMARY KEY (id);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_product_markup_percent_check" CHECK (product_markup_percent >= 0::numeric AND product_markup_percent <= 100::numeric);
ALTER TABLE public."storefront_categories" ADD CONSTRAINT "storefront_categories_name_check" CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 60);
ALTER TABLE public."storefront_categories" ADD CONSTRAINT "storefront_categories_not_self_parent" CHECK (parent_id IS NULL OR parent_id <> id);
ALTER TABLE public."storefront_categories" ADD CONSTRAINT "storefront_categories_pkey" PRIMARY KEY (id);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_input_schema_array_check" CHECK (jsonb_typeof(input_schema) = 'array'::text AND jsonb_array_length(input_schema) <= 12);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_lead_time_hours_check" CHECK (lead_time_hours IS NULL OR lead_time_hours >= 0);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_notes_check" CHECK (char_length(notes) <= 1000);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_pkey" PRIMARY KEY (id);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_supplier_id_product_id_key" UNIQUE (supplier_id, product_id);
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_unit_cost_check" CHECK (unit_cost >= 0::numeric);
ALTER TABLE public."suppliers" ADD CONSTRAINT "suppliers_name_check" CHECK (char_length(btrim(name)) >= 2 AND char_length(btrim(name)) <= 120);
ALTER TABLE public."suppliers" ADD CONSTRAINT "suppliers_notes_check" CHECK (char_length(notes) <= 2000);
ALTER TABLE public."suppliers" ADD CONSTRAINT "suppliers_pkey" PRIMARY KEY (id);
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY (id);
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_distinct_users" CHECK (sender_id <> recipient_id);
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_note_length" CHECK (note IS NULL OR char_length(note) <= 120);
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_pkey" PRIMARY KEY (id);
ALTER TABLE public."wallets" ADD CONSTRAINT "wallets_balance_syp_nonnegative" CHECK (balance_syp >= 0::numeric);
ALTER TABLE public."wallets" ADD CONSTRAINT "wallets_balance_usd_nonnegative" CHECK (balance_usd >= 0::numeric);
ALTER TABLE public."wallets" ADD CONSTRAINT "wallets_pkey" PRIMARY KEY (user_id);

ALTER SEQUENCE public."baran_auto_support_queue_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;
ALTER SEQUENCE public."baran_homscard_catalog_change_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;
-- Standalone sequence: public."baran_member_number_seq" (no OWNED BY dependency in production).
ALTER SEQUENCE public."baran_visitor_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;
ALTER SEQUENCE public."fx_rate_snapshots_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;

CREATE INDEX account_recovery_audit_admin_id_idx ON public.account_recovery_audit USING btree (admin_id);
CREATE INDEX account_recovery_audit_target_created_idx ON public.account_recovery_audit USING btree (target_user_id, created_at DESC);
CREATE INDEX admin_audit_log_admin_id_idx ON public.admin_audit_log USING btree (admin_id);
CREATE INDEX admin_audit_log_created_idx ON public.admin_audit_log USING btree (created_at DESC);
CREATE INDEX admin_finance_entries_created_by_idx ON public.admin_finance_entries USING btree (created_by);
CREATE UNIQUE INDEX admin_finance_entries_deposit_request_uq ON public.admin_finance_entries USING btree (deposit_request_id) WHERE (deposit_request_id IS NOT NULL);
CREATE UNIQUE INDEX admin_finance_entries_order_currency_uq ON public.admin_finance_entries USING btree (order_id, currency) WHERE (order_id IS NOT NULL);
CREATE UNIQUE INDEX admin_treasury_baro_wallet_allocation_uidx ON public.admin_treasury_entries USING btree (reference) WHERE (reference ~~ 'baro-wallet-allocation:%'::text);
CREATE INDEX admin_treasury_entries_created_at_idx ON public.admin_treasury_entries USING btree (created_at DESC);
CREATE UNIQUE INDEX admin_treasury_one_opening_per_currency ON public.admin_treasury_entries USING btree (currency) WHERE (entry_type = 'opening_balance'::text);
CREATE UNIQUE INDEX admin_treasury_shamcash_deposit_reference_uidx ON public.admin_treasury_entries USING btree (reference) WHERE (reference ~~ 'shamcash-deposit:%'::text);
CREATE UNIQUE INDEX admin_treasury_wallet_advance_settlement_uidx ON public.admin_treasury_entries USING btree (reference) WHERE (reference ~~ 'wallet-advance-settlement:%'::text);
CREATE UNIQUE INDEX admin_wallet_advances_transfer_reference_uq ON public.admin_wallet_advances USING btree (transfer_reference) WHERE (transfer_reference IS NOT NULL);
CREATE INDEX ai_usage_events_created_at_idx ON public.ai_usage_events USING btree (created_at DESC);
CREATE INDEX ai_usage_events_function_created_idx ON public.ai_usage_events USING btree (function_name, created_at DESC);
CREATE INDEX ai_usage_events_status_created_idx ON public.ai_usage_events USING btree (usage_status, created_at DESC);
CREATE INDEX baran_admin_chat_presence_conversation_seen_idx ON public.baran_admin_chat_presence USING btree (conversation_id, last_seen_at DESC);
CREATE INDEX baran_admin_memory_active_updated_idx ON public.baran_admin_memory USING btree (is_active, updated_at DESC);
CREATE INDEX baran_admin_memory_created_by_idx ON public.baran_admin_memory USING btree (created_by);
CREATE INDEX baran_admin_work_plan_assigned_to_idx ON public.baran_admin_work_plan USING btree (assigned_to, status, created_at DESC) WHERE (assigned_to IS NOT NULL);
CREATE INDEX baran_admin_work_plan_created_by_idx ON public.baran_admin_work_plan USING btree (created_by);
CREATE INDEX baran_admin_work_plan_status_priority_idx ON public.baran_admin_work_plan USING btree (status, priority, created_at);
CREATE INDEX baran_admin_work_plan_updated_by_idx ON public.baran_admin_work_plan USING btree (updated_by);
CREATE INDEX baran_auto_support_queue_state_created_idx ON public.baran_auto_support_queue USING btree (state, created_at);
CREATE INDEX baran_customer_chat_presence_conversation_seen_idx ON public.baran_customer_chat_presence USING btree (conversation_id, last_seen_at DESC);
CREATE INDEX baran_direct_conversations_last_message_idx ON public.baran_direct_conversations USING btree (last_message_at DESC NULLS LAST);
CREATE INDEX baran_direct_conversations_started_by_idx ON public.baran_direct_conversations USING btree (started_by);
CREATE INDEX baran_direct_messages_conversation_idx ON public.baran_direct_messages USING btree (conversation_id, created_at);
CREATE INDEX baran_direct_messages_sender_id_idx ON public.baran_direct_messages USING btree (sender_id);
CREATE INDEX baran_guest_support_messages_ticket_created_idx ON public.baran_guest_support_messages USING btree (ticket_id, created_at);
CREATE INDEX baran_guest_support_tickets_email_created_idx ON public.baran_guest_support_tickets USING btree (lower(email), created_at DESC);
CREATE INDEX baran_guest_support_tickets_status_created_idx ON public.baran_guest_support_tickets USING btree (status, created_at DESC);
CREATE INDEX baran_homscard_audit_items_run_status_idx ON public.baran_homscard_audit_items USING btree (run_id, page_status);
CREATE INDEX baran_homscard_audit_runs_updated_idx ON public.baran_homscard_audit_runs USING btree (updated_at DESC);
CREATE INDEX baran_homscard_catalog_cache_present_idx ON public.baran_homscard_catalog_cache USING btree (is_present, last_seen_at DESC);
CREATE INDEX baran_homscard_catalog_change_events_detected_idx ON public.baran_homscard_catalog_change_events USING btree (detected_at DESC);
CREATE INDEX baran_homscard_catalog_change_events_product_idx ON public.baran_homscard_catalog_change_events USING btree (product_id, detected_at DESC);
CREATE INDEX baran_homscard_catalog_sync_runs_started_idx ON public.baran_homscard_catalog_sync_runs USING btree (started_at DESC);
CREATE INDEX baran_homscard_import_registry_product_idx ON public.baran_homscard_import_registry USING btree (product_id);
CREATE INDEX baran_homscard_import_registry_readiness_idx ON public.baran_homscard_import_registry USING btree (supplier_availability, pricing_ready, delivery_ready, input_ready, sale_enabled);
CREATE INDEX baran_notifications_recipient_created_idx ON public.baran_notifications USING btree (recipient_id, created_at DESC);
CREATE INDEX baran_notifications_unread_idx ON public.baran_notifications USING btree (recipient_id, created_at DESC) WHERE (read_at IS NULL);
CREATE INDEX baran_push_delivery_logs_notification_idx ON public.baran_push_delivery_logs USING btree (notification_id, created_at DESC);
CREATE INDEX baran_push_delivery_logs_status_updated_idx ON public.baran_push_delivery_logs USING btree (status, updated_at DESC);
CREATE INDEX baran_push_subscriptions_user_id_idx ON public.baran_push_subscriptions USING btree (user_id);
CREATE INDEX baran_staff_roles_created_by_idx ON public.baran_staff_roles USING btree (created_by);
CREATE INDEX baran_support_messages_sender_created_idx ON public.baran_support_messages USING btree (sender_id, created_at DESC);
CREATE INDEX baran_support_messages_ticket_created_idx ON public.baran_support_messages USING btree (feedback_id, created_at, id);
CREATE INDEX baran_visitor_events_created_at_idx ON public.baran_visitor_events USING btree (created_at DESC);
CREATE INDEX baran_visitor_events_session_created_idx ON public.baran_visitor_events USING btree (session_id, created_at DESC);
CREATE INDEX baro_manual_backups_created_idx ON public.baro_manual_backup_snapshots USING btree (created_at DESC);
CREATE INDEX baro_external_sales_created_idx ON public.baro_manual_external_sales USING btree (created_at DESC);
CREATE INDEX baro_external_sales_supplier_idx ON public.baro_manual_external_sales USING btree (supplier_id, created_at DESC);
CREATE UNIQUE INDEX baro_external_sale_ledger_entry_once ON public.baro_manual_finance_entries USING btree (external_sale_id, entry_type) WHERE (external_sale_id IS NOT NULL);
CREATE INDEX baro_finance_created_at_idx ON public.baro_manual_finance_entries USING btree (created_at DESC);
CREATE INDEX baro_finance_order_id_idx ON public.baro_manual_finance_entries USING btree (order_id);
CREATE UNIQUE INDEX baro_finance_order_sale_once ON public.baro_manual_finance_entries USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (entry_type = 'sale_received'::text) AND (status = 'posted'::text));
CREATE UNIQUE INDEX baro_finance_order_supplier_cost_once ON public.baro_manual_finance_entries USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (entry_type = 'supplier_cost'::text) AND (status = 'posted'::text));
CREATE INDEX baro_finance_reversal_of_idx ON public.baro_manual_finance_entries USING btree (reversal_of);
CREATE UNIQUE INDEX baro_manual_opening_balance_once ON public.baro_manual_finance_entries USING btree (currency) WHERE ((entry_type = 'opening_balance'::text) AND (status = 'posted'::text));
CREATE INDEX baro_price_history_product_created_idx ON public.baro_manual_product_price_history USING btree (product_code, created_at DESC);
CREATE INDEX baro_manual_settings_updated_by_idx ON public.baro_manual_settings USING btree (updated_by) WHERE (updated_by IS NOT NULL);
CREATE INDEX baro_supplier_events_order_idx ON public.baro_manual_supplier_events USING btree (order_id);
CREATE INDEX baro_supplier_events_supplier_created_idx ON public.baro_manual_supplier_events USING btree (supplier_id, created_at DESC);
CREATE INDEX baro_supplier_products_product_idx ON public.baro_manual_supplier_products USING btree (product_code, is_active);
CREATE INDEX baro_manual_suppliers_active_name_idx ON public.baro_manual_suppliers USING btree (is_active, name);
CREATE INDEX baro_manual_wallet_holds_user_created_idx ON public.baro_manual_wallet_holds USING btree (user_id, created_at DESC);
CREATE INDEX coupon_redemptions_user_coupon_idx ON public.coupon_redemptions USING btree (user_id, coupon_id);
CREATE INDEX customer_admin_notes_updated_by_idx ON public.customer_admin_notes USING btree (updated_by);
CREATE INDEX customer_auth_attempts_identifier_created_idx ON public.customer_auth_attempts USING btree (identifier_hash, created_at DESC);
CREATE INDEX customer_auth_attempts_ip_created_idx ON public.customer_auth_attempts USING btree (ip_hash, created_at DESC);
CREATE UNIQUE INDEX customer_feedback_one_review_per_order ON public.customer_feedback USING btree (order_id) WHERE (feedback_type = 'review'::text);
CREATE INDEX customer_feedback_reviewer_id_idx ON public.customer_feedback USING btree (reviewer_id);
CREATE INDEX customer_feedback_status_created_idx ON public.customer_feedback USING btree (status, created_at DESC);
CREATE INDEX customer_feedback_support_assignee_idx ON public.customer_feedback USING btree (assigned_admin_id, updated_at DESC) WHERE (feedback_type = 'support'::text);
CREATE INDEX customer_feedback_support_priority_idx ON public.customer_feedback USING btree (priority, updated_at DESC) WHERE (feedback_type = 'support'::text);
CREATE UNIQUE INDEX customer_feedback_ticket_code_uidx ON public.customer_feedback USING btree (ticket_code) WHERE (ticket_code IS NOT NULL);
CREATE INDEX customer_feedback_unread_support_idx ON public.customer_feedback USING btree (created_at DESC) WHERE ((feedback_type = 'support'::text) AND (status = ANY (ARRAY['pending'::text, 'in_progress'::text])) AND (admin_read_at IS NULL));
CREATE INDEX customer_feedback_user_created_idx ON public.customer_feedback USING btree (user_id, created_at DESC);
CREATE INDEX customer_presence_last_seen_idx ON public.customer_presence USING btree (last_seen_at DESC);
CREATE INDEX customer_referrals_referrer_idx ON public.customer_referrals USING btree (referrer_user_id, created_at DESC);
CREATE INDEX customer_referrals_status_idx ON public.customer_referrals USING btree (status, created_at DESC);
CREATE INDEX customer_security_events_created_at_idx ON public.customer_security_events USING btree (created_at DESC);
CREATE INDEX customer_security_events_user_id_idx ON public.customer_security_events USING btree (user_id, created_at DESC);
CREATE INDEX deposit_requests_reviewer_id_idx ON public.deposit_requests USING btree (reviewer_id);
CREATE UNIQUE INDEX deposit_requests_transfer_reference_unique ON public.deposit_requests USING btree (payment_method, lower(btrim(transfer_reference)));
CREATE INDEX deposit_requests_user_created_idx ON public.deposit_requests USING btree (user_id, created_at DESC);
CREATE INDEX fx_rate_snapshots_fetched_idx ON public.fx_rate_snapshots USING btree (fetched_at DESC);
CREATE INDEX leo_manual_order_events_order_created_idx ON public.leo_manual_order_events USING btree (order_id, created_at DESC);
CREATE INDEX leo_manual_orders_active_player_package_idx ON public.leo_manual_orders USING btree (user_id, product_code, lower(btrim(player_id))) WHERE (status <> ALL (ARRAY['completed'::text, 'failed'::text, 'cancelled'::text]));
CREATE INDEX leo_manual_orders_status_created_idx ON public.leo_manual_orders USING btree (status, created_at DESC);
CREATE INDEX leo_manual_orders_user_created_idx ON public.leo_manual_orders USING btree (user_id, created_at DESC);
CREATE UNIQUE INDEX leo_manual_orders_user_idempotency_uidx ON public.leo_manual_orders USING btree (user_id, idempotency_key) WHERE (idempotency_key IS NOT NULL);
CREATE INDEX leo_manual_products_supplier_id_idx ON public.leo_manual_products USING btree (supplier_id);
CREATE INDEX loyalty_coupons_user_status_idx ON public.loyalty_coupons USING btree (user_id, status, created_at DESC);
CREATE INDEX loyalty_transactions_created_by_idx ON public.loyalty_transactions USING btree (created_by);
CREATE INDEX loyalty_transactions_manual_order_id_idx ON public.loyalty_transactions USING btree (manual_order_id);
CREATE UNIQUE INDEX loyalty_transactions_one_manual_order_earn ON public.loyalty_transactions USING btree (manual_order_id) WHERE ((manual_order_id IS NOT NULL) AND (transaction_type = 'earn'::text));
CREATE UNIQUE INDEX loyalty_transactions_one_order_earn ON public.loyalty_transactions USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (transaction_type = 'earn'::text));
CREATE INDEX loyalty_transactions_order_id_idx ON public.loyalty_transactions USING btree (order_id);
CREATE INDEX loyalty_transactions_user_idx ON public.loyalty_transactions USING btree (user_id, created_at DESC);
CREATE INDEX order_fulfillment_dispatch_queue_idx ON public.order_fulfillment USING btree (dispatch_state, next_retry_at, updated_at) WHERE (dispatch_state = ANY (ARRAY['queued'::text, 'awaiting_result'::text, 'manual_review'::text]));
CREATE INDEX order_fulfillment_supplier_idx ON public.order_fulfillment USING btree (supplier_id);
CREATE INDEX order_fulfillment_updated_by_idx ON public.order_fulfillment USING btree (updated_by);
CREATE INDEX order_status_events_changed_by_idx ON public.order_status_events USING btree (changed_by);
CREATE INDEX order_status_events_order_idx ON public.order_status_events USING btree (order_id, created_at DESC);
CREATE INDEX orders_created_at_idx ON public.orders USING btree (created_at DESC);
CREATE INDEX orders_status_idx ON public.orders USING btree (status);
CREATE UNIQUE INDEX orders_user_client_request_unique ON public.orders USING btree (user_id, client_request_id) WHERE (client_request_id IS NOT NULL);
CREATE INDEX orders_user_id_idx ON public.orders USING btree (user_id);
CREATE INDEX product_storefront_placements_category_idx ON public.product_storefront_placements USING btree (category_id, is_visible);
CREATE INDEX products_active_category_group_sort_idx ON public.products USING btree (category, catalog_group, sort_order) WHERE (is_active = true);
CREATE INDEX products_active_category_sort_idx ON public.products USING btree (is_active, category, sort_order, created_at DESC);
CREATE UNIQUE INDEX profiles_member_code_key ON public.profiles USING btree (member_code);
CREATE INDEX store_announcements_created_by_idx ON public.store_announcements USING btree (created_by);
CREATE INDEX store_campaigns_coupon_id_idx ON public.store_campaigns USING btree (coupon_id);
CREATE INDEX store_campaigns_created_by_idx ON public.store_campaigns USING btree (created_by);
CREATE INDEX store_campaigns_public_idx ON public.store_campaigns USING btree (status, starts_at, ends_at, priority);
CREATE INDEX store_coupons_active_dates_idx ON public.store_coupons USING btree (is_active, starts_at, ends_at);
CREATE UNIQUE INDEX store_coupons_code_unique ON public.store_coupons USING btree (upper(code));
CREATE INDEX store_coupons_created_by_idx ON public.store_coupons USING btree (created_by);
CREATE INDEX store_settings_updated_by_idx ON public.store_settings USING btree (updated_by);
CREATE INDEX storefront_categories_active_sort_idx ON public.storefront_categories USING btree (is_active, sort_order, name);
CREATE UNIQUE INDEX storefront_categories_parent_name_key ON public.storefront_categories USING btree (COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
CREATE INDEX supplier_products_preferred_idx ON public.supplier_products USING btree (product_id, is_preferred);
CREATE INDEX supplier_products_product_idx ON public.supplier_products USING btree (product_id);
CREATE UNIQUE INDEX supplier_products_supplier_sku_key ON public.supplier_products USING btree (supplier_id, supplier_sku) WHERE ((supplier_sku IS NOT NULL) AND (btrim(supplier_sku) <> ''::text));
CREATE UNIQUE INDEX supplier_products_supplier_sku_unique ON public.supplier_products USING btree (supplier_id, supplier_sku);
CREATE UNIQUE INDEX wallet_transactions_baro_manual_order_charge_uidx ON public.wallet_transactions USING btree (baro_manual_order_id) WHERE ((baro_manual_order_id IS NOT NULL) AND (transaction_type = 'baro_manual_wallet_charge'::text));
CREATE UNIQUE INDEX wallet_transactions_one_deposit_request_per_type ON public.wallet_transactions USING btree (deposit_request_id, transaction_type) WHERE (deposit_request_id IS NOT NULL);
CREATE UNIQUE INDEX wallet_transactions_one_order_payment ON public.wallet_transactions USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (transaction_type = 'order_payment'::text));
CREATE UNIQUE INDEX wallet_transactions_one_order_refund ON public.wallet_transactions USING btree (order_id) WHERE ((order_id IS NOT NULL) AND (transaction_type = 'order_refund'::text));
CREATE INDEX wallet_transactions_user_id_idx ON public.wallet_transactions USING btree (user_id);
CREATE INDEX wallet_transfers_recipient_created_idx ON public.wallet_transfers USING btree (recipient_id, created_at DESC);
CREATE INDEX wallet_transfers_sender_created_idx ON public.wallet_transfers USING btree (sender_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.admin_adjust_loyalty(p_admin_id uuid, p_user_id uuid, p_points bigint, p_description text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_balance bigint;
  v_type text;
  v_amount bigint;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;
  if p_points = 0 or abs(p_points) > 1000000 then raise exception 'Invalid points amount'; end if;
  if p_description is null or char_length(btrim(p_description)) not between 2 and 300 then
    raise exception 'Description must be 2 to 300 characters';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'Customer not found'; end if;
  insert into public.customer_loyalty(user_id) values(p_user_id) on conflict(user_id) do nothing;
  select points_balance into v_balance from public.customer_loyalty where user_id=p_user_id for update;
  if v_balance + p_points < 0 then raise exception 'Insufficient loyalty points'; end if;
  v_type := case when p_points > 0 then 'earn' else 'redeem' end;
  v_amount := abs(p_points);
  update public.customer_loyalty
  set points_balance = points_balance + p_points,
      lifetime_earned = lifetime_earned + case when p_points > 0 then p_points else 0 end,
      updated_at = now()
  where user_id = p_user_id returning points_balance into v_balance;
  insert into public.loyalty_transactions(user_id,points,transaction_type,description,created_by)
  values(p_user_id,v_amount,v_type,btrim(p_description),p_admin_id);
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'loyalty_adjust','customer',p_user_id::text,
    jsonb_build_object('points_delta',p_points,'balance_after',v_balance,'description',btrim(p_description)));
  return jsonb_build_object('user_id',p_user_id,'points_balance',v_balance,'points_delta',p_points);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_customer_directory_totals(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users a where a.user_id = p_admin_id
  ) then
    raise exception 'Administrator access required';
  end if;

  select jsonb_build_object(
    'users', (
      select count(*)
      from public.profiles p
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    ),
    'balance_usd', (
      select coalesce(sum(w.balance_usd), 0)
      from public.wallets w
      join public.profiles p on p.id = w.user_id
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    ),
    'balance_syp', (
      select coalesce(sum(w.balance_syp), 0)
      from public.wallets w
      join public.profiles p on p.id = w.user_id
      where not exists (
        select 1 from public.admin_users a where a.user_id = p.id
      )
    )
  ) into result;

  return result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_delete_support_ticket(p_admin_id uuid, p_feedback_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_ticket public.customer_feedback%rowtype;
begin
  if p_admin_id is null or public.admin_is_user(p_admin_id) is distinct from true then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  if p_feedback_id is null then
    raise exception 'ticket id required' using errcode = '22023';
  end if;
  select * into v_ticket
  from public.customer_feedback
  where id = p_feedback_id and feedback_type = 'support'
  for update;
  if not found then
    raise exception 'support ticket not found' using errcode = 'P0002';
  end if;
  delete from public.customer_feedback where id = p_feedback_id;
  insert into public.admin_audit_log(admin_id, action, entity_type, entity_id, details)
  values (p_admin_id, 'support_ticket_deleted', 'customer_feedback', p_feedback_id::text,
    jsonb_build_object('ticket_code',v_ticket.ticket_code,'subject',v_ticket.subject,
      'deleted_at',now(),'auto_reply_queue_cascade',true));
  return jsonb_build_object('success',true,'ticket_code',v_ticket.ticket_code);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_finance_add(p_admin_id uuid, p_entry_type text, p_title text, p_product_name text, p_amount numeric, p_quantity integer, p_unit_sale_price numeric, p_unit_cost_price numeric, p_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_amount numeric(14,2);
  v_cost numeric(14,2);
  v_row public.admin_finance_entries%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;

  if p_entry_type not in ('capital','sale','expense') then
    raise exception 'Invalid finance entry type';
  end if;
  if p_currency not in ('USD','SYP') then
    raise exception 'Invalid currency';
  end if;
  if p_title is null or length(btrim(p_title)) not between 2 and 160 then
    raise exception 'Title must be between 2 and 160 characters';
  end if;

  if p_entry_type = 'sale' then
    if p_product_name is null or length(btrim(p_product_name)) not between 1 and 160
       or p_quantity is null or p_quantity < 1
       or p_unit_sale_price is null or p_unit_sale_price <= 0
       or p_unit_cost_price is null or p_unit_cost_price < 0 then
      raise exception 'Invalid sale details';
    end if;
    v_amount := round(p_quantity * p_unit_sale_price, 2);
    v_cost := round(p_quantity * p_unit_cost_price, 2);
    insert into public.admin_finance_entries(
      entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
      amount,cost_amount,currency,created_by
    ) values (
      p_entry_type,btrim(p_title),btrim(p_product_name),p_quantity,
      p_unit_sale_price,p_unit_cost_price,v_amount,v_cost,p_currency,p_admin_id
    ) returning * into v_row;
  else
    if p_amount is null or p_amount <= 0 then
      raise exception 'Amount must be greater than zero';
    end if;
    v_amount := round(p_amount,2);
    insert into public.admin_finance_entries(
      entry_type,title,amount,cost_amount,currency,created_by
    ) values (
      p_entry_type,btrim(p_title),v_amount,0,p_currency,p_admin_id
    ) returning * into v_row;
  end if;

  return jsonb_build_object(
    'id',v_row.id,'entry_type',v_row.entry_type,'title',v_row.title,
    'amount',v_row.amount,'cost_amount',v_row.cost_amount,'currency',v_row.currency
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_finance_data(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today_start timestamptz := date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
  v_week_start timestamptz := (date_trunc('day', now() at time zone 'Asia/Damascus') - interval '6 days') at time zone 'Asia/Damascus';
  v_month_start timestamptz := date_trunc('month', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
  v_result jsonb;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;

  select jsonb_build_object(
    'totals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'currency',c.currency,'capital',coalesce(a.capital,0),'sales',coalesce(a.sales,0),
        'cost',coalesce(a.cost,0),'expenses',coalesce(a.expenses,0),
        'profit',coalesce(a.sales,0)-coalesce(a.cost,0)-coalesce(a.expenses,0),
        'today_sales',coalesce(a.today_sales,0),'today_cost',coalesce(a.today_cost,0),
        'today_expenses',coalesce(a.today_expenses,0),
        'today_gross_profit',coalesce(a.today_sales,0)-coalesce(a.today_cost,0),
        'today_profit',coalesce(a.today_sales,0)-coalesce(a.today_cost,0)-coalesce(a.today_expenses,0),
        'week_sales',coalesce(a.week_sales,0),'week_cost',coalesce(a.week_cost,0),
        'week_expenses',coalesce(a.week_expenses,0),
        'week_gross_profit',coalesce(a.week_sales,0)-coalesce(a.week_cost,0),
        'week_profit',coalesce(a.week_sales,0)-coalesce(a.week_cost,0)-coalesce(a.week_expenses,0),
        'month_sales',coalesce(a.month_sales,0),'month_cost',coalesce(a.month_cost,0),
        'month_expenses',coalesce(a.month_expenses,0),
        'month_gross_profit',coalesce(a.month_sales,0)-coalesce(a.month_cost,0),
        'month_profit',coalesce(a.month_sales,0)-coalesce(a.month_cost,0)-coalesce(a.month_expenses,0)
      ) order by c.currency)
      from (values ('USD'::text),('SYP'::text)) as c(currency)
      left join lateral (
        select
          sum(amount) filter(where entry_type='capital') capital,
          sum(amount) filter(where entry_type='sale') sales,
          sum(cost_amount) filter(where entry_type='sale') cost,
          sum(amount) filter(where entry_type='expense') expenses,
          sum(amount) filter(where entry_type='sale' and created_at>=v_today_start) today_sales,
          sum(cost_amount) filter(where entry_type='sale' and created_at>=v_today_start) today_cost,
          sum(amount) filter(where entry_type='expense' and created_at>=v_today_start) today_expenses,
          sum(amount) filter(where entry_type='sale' and created_at>=v_week_start) week_sales,
          sum(cost_amount) filter(where entry_type='sale' and created_at>=v_week_start) week_cost,
          sum(amount) filter(where entry_type='expense' and created_at>=v_week_start) week_expenses,
          sum(amount) filter(where entry_type='sale' and created_at>=v_month_start) month_sales,
          sum(cost_amount) filter(where entry_type='sale' and created_at>=v_month_start) month_cost,
          sum(amount) filter(where entry_type='expense' and created_at>=v_month_start) month_expenses
        from public.admin_finance_entries e where e.currency=c.currency
      ) a on true
    ),'[]'::jsonb),
    'product_report',coalesce((
      select jsonb_agg(jsonb_build_object('product_name',p.product_name,'currency',p.currency,
        'quantity',p.quantity,'sales',p.sales,'cost',p.cost,'gross_profit',p.sales-p.cost)
        order by p.currency,p.sales desc,p.product_name)
      from (
        select coalesce(nullif(btrim(product_name),''),'منتج غير محدد') product_name,currency,
          sum(coalesce(quantity,0))::bigint quantity,sum(amount) sales,sum(cost_amount) cost
        from public.admin_finance_entries
        where entry_type='sale' and created_at>=v_month_start and currency in ('USD','SYP')
        group by coalesce(nullif(btrim(product_name),''),'منتج غير محدد'),currency
      ) p
    ),'[]'::jsonb),
    'entries',coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc)
      from (select id,entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
        amount,cost_amount,currency,order_id,created_at from public.admin_finance_entries
        order by created_at desc limit 150) x
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_finance_product_report(p_admin_id uuid, p_month integer, p_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_start timestamptz;
  v_end timestamptz;
  v_report jsonb;
begin
  if not exists (
    select 1 from public.admin_users where user_id = p_admin_id
  ) then
    raise exception 'Administrator access required';
  end if;

  if p_month is null or p_month < 1 or p_month > 12
     or p_year is null or p_year < 2020 or p_year > 2100 then
    raise exception 'Invalid report period';
  end if;

  v_start := pg_catalog.make_date(p_year, p_month, 1)::timestamp
             at time zone 'Asia/Damascus';
  v_end := (pg_catalog.make_date(p_year, p_month, 1) + interval '1 month')
           at time zone 'Asia/Damascus';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_name', p.product_name,
        'currency', p.currency,
        'quantity', p.quantity,
        'sales', p.sales,
        'cost', p.cost,
        'gross_profit', p.sales - p.cost
      )
      order by p.currency, p.sales desc, p.product_name
    ),
    '[]'::jsonb
  )
  into v_report
  from (
    select
      coalesce(nullif(btrim(product_name), ''), 'منتج غير محدد') as product_name,
      currency,
      sum(coalesce(quantity, 0))::bigint as quantity,
      sum(amount) as sales,
      sum(cost_amount) as cost
    from public.admin_finance_entries
    where entry_type = 'sale'
      and created_at >= v_start
      and created_at < v_end
      and currency in ('USD', 'SYP')
    group by coalesce(nullif(btrim(product_name), ''), 'منتج غير محدد'), currency
  ) p;

  return v_report;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_is_user(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.admin_users a where a.user_id = p_user_id
  );
$function$;
CREATE OR REPLACE FUNCTION public.admin_monitor_snapshot(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_job record;
  v_latest_run record;
  v_latest_service record;
  v_alerts jsonb;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception 'administrator access required';
  end if;

  select j.jobid, j.jobname, j.schedule, j.active
  into v_job
  from cron.job j
  where j.jobname = 'baran-game-admin-monitor-15m'
  limit 1;

  -- Use the monitor's own indexed run history instead of scanning cron.job_run_details.
  select r.checked_at, r.result
  into v_latest_run
  from private.baran_monitor_runs r
  where coalesce(r.result->>'monitor_type','store') <> 'service_health'
  order by r.checked_at desc
  limit 1;

  select r.result, r.checked_at
  into v_latest_service
  from private.baran_monitor_runs r
  where r.result->>'monitor_type' = 'service_health'
  order by r.checked_at desc
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'issue_code', a.issue_code,
    'severity', a.severity,
    'message', a.message,
    'details', a.details,
    'first_seen_at', a.first_seen_at,
    'last_seen_at', a.last_seen_at,
    'occurrences', a.occurrences
  ) order by case a.severity when 'critical' then 1 when 'warning' then 2 else 3 end,
    a.last_seen_at desc), '[]'::jsonb)
  into v_alerts
  from private.baran_monitor_alerts a
  where a.resolved_at is null;

  return jsonb_build_object(
    'job', case when v_job.jobid is null then null else jsonb_build_object(
      'name', v_job.jobname, 'schedule', v_job.schedule, 'active', v_job.active
    ) end,
    'last_run', case when v_latest_run.checked_at is null then null else jsonb_build_object(
      'status', 'observed', 'started_at', v_latest_run.checked_at,
      'ended_at', v_latest_run.checked_at, 'message', 'Latest stored monitor snapshot'
    ) end,
    'latest_check', v_latest_run.result,
    'service_check', case when v_latest_service.checked_at is null then null
      else v_latest_service.result end,
    'active_alerts', v_alerts,
    'active_alert_count', jsonb_array_length(v_alerts)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_review_deposit(p_request_id uuid, p_decision text, p_reviewer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
begin
  if p_reviewer_id is null
     or not exists(select 1 from public.admin_users a where a.user_id=p_reviewer_id) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;

  select * into v_request from public.deposit_requests
  where id=p_request_id for update;
  if not found then raise exception 'Deposit request not found'; end if;
  if v_request.status<>'pending' then raise exception 'Deposit request already reviewed'; end if;

  if p_decision='approved' then
    select * into v_wallet from public.wallets where user_id=v_request.user_id for update;
    if not found then raise exception 'Customer wallet not found'; end if;
    if v_request.currency='USD' then
      update public.wallets set balance_usd=balance_usd+v_request.amount where user_id=v_request.user_id;
    elsif v_request.currency='SYP' then
      update public.wallets set balance_syp=balance_syp+v_request.amount where user_id=v_request.user_id;
    else
      raise exception 'Unsupported deposit currency';
    end if;

    insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
    values(v_request.user_id,v_request.amount,v_request.currency,'deposit','Sham Cash deposit request '||v_request.id::text);

    if v_request.request_source='customer' then
      insert into public.admin_finance_entries(
        entry_type,title,amount,cost_amount,currency,created_by,deposit_request_id
      ) values (
        'deposit',
        'حوالة شام كاش واردة — رصيد مستحق للزبون',
        round(v_request.amount,2),0,v_request.currency,p_reviewer_id,v_request.id
      )
      on conflict (deposit_request_id) where deposit_request_id is not null do nothing;
    end if;
  end if;

  update public.deposit_requests set status=p_decision,reviewed_at=now(),reviewer_id=p_reviewer_id
  where id=p_request_id;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_reviewer_id,'deposit_'||p_decision,'deposit_request',p_request_id::text,
    jsonb_build_object('customer_id',v_request.user_id,'amount',v_request.amount,
      'currency',v_request.currency,'transfer_reference',v_request.transfer_reference,
      'payment_method',v_request.payment_method));
  return jsonb_build_object('ok',true,'request_id',p_request_id,'status',p_decision,
    'amount',v_request.amount,'currency',v_request.currency);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_set_baran_club_controls(p_admin_id uuid, p_club_enabled boolean, p_points_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_before public.baran_club_controls%rowtype;
  v_after public.baran_club_controls%rowtype;
begin
  if p_admin_id is null or not exists (
    select 1 from public.admin_users where user_id = p_admin_id
  ) then
    raise exception 'administrator_required' using errcode = '42501';
  end if;

  if p_club_enabled is null or p_points_enabled is null then
    raise exception 'both_control_values_required' using errcode = '22023';
  end if;

  if p_points_enabled and not p_club_enabled then
    raise exception 'points_require_club_enabled' using errcode = '22023';
  end if;

  select * into v_before
  from public.baran_club_controls
  where id = 1
  for update;

  if not found then
    raise exception 'club_controls_not_initialized' using errcode = '55000';
  end if;

  update public.baran_club_controls
  set club_enabled = p_club_enabled,
      points_enabled = p_points_enabled,
      activated_at = case
        when p_club_enabled and v_before.activated_at is null then now()
        else v_before.activated_at
      end,
      activated_by = case
        when p_club_enabled and v_before.activated_at is null then p_admin_id
        else v_before.activated_by
      end,
      updated_by = p_admin_id,
      updated_at = now()
  where id = 1
  returning * into v_after;

  insert into public.admin_audit_log (
    admin_id, action, entity_type, entity_id, details, actor_type
  ) values (
    p_admin_id,
    'baran_club_controls_updated',
    'baran_club_controls',
    '1',
    jsonb_build_object(
      'before', jsonb_build_object(
        'club_enabled', v_before.club_enabled,
        'points_enabled', v_before.points_enabled,
        'activated_at', v_before.activated_at
      ),
      'after', jsonb_build_object(
        'club_enabled', v_after.club_enabled,
        'points_enabled', v_after.points_enabled,
        'activated_at', v_after.activated_at
      )
    ),
    'admin'
  );

  return jsonb_build_object(
    'club_enabled', v_after.club_enabled,
    'points_enabled', v_after.points_enabled,
    'activated_at', v_after.activated_at,
    'updated_at', v_after.updated_at
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_treasury_add(p_admin_id uuid, p_entry_type text, p_title text, p_amount numeric, p_currency text, p_reference text DEFAULT NULL::text, p_notes text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.admin_treasury_entries%rowtype;
begin
 if not exists(select 1 from public.admin_users where user_id=p_admin_id) then raise exception 'Administrator access required'; end if;
 if p_entry_type not in ('opening_balance','capital_in','capital_out','cash_in','cash_out','transfer_in','transfer_out','correction_in','correction_out') then raise exception 'Invalid treasury entry type'; end if;
 if p_currency not in ('USD','SYP') then raise exception 'Invalid currency'; end if;
 if p_title is null or length(btrim(p_title)) not between 2 and 160 then raise exception 'Invalid title'; end if;
 if p_amount is null or p_amount<=0 or p_amount>999999999999 then raise exception 'Invalid amount'; end if;
 if p_entry_type='opening_balance' and exists(select 1 from public.admin_treasury_entries where currency=p_currency and entry_type='opening_balance') then raise exception 'Opening balance already recorded for this currency'; end if;
 insert into public.admin_treasury_entries(entry_type,title,amount,currency,reference,notes,created_by)
 values(p_entry_type,btrim(p_title),round(p_amount,2),p_currency,nullif(btrim(coalesce(p_reference,'')),''),btrim(coalesce(p_notes,'')),p_admin_id)
 returning * into v_row;
 insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details,actor_type)
 values(p_admin_id,'treasury_entry_created','admin_treasury_entry',v_row.id::text,jsonb_build_object('entry_type',v_row.entry_type,'title',v_row.title,'amount',v_row.amount,'currency',v_row.currency,'reference',v_row.reference),'admin');
 return jsonb_build_object('id',v_row.id,'entry_type',v_row.entry_type,'amount',v_row.amount,'currency',v_row.currency,'created_at',v_row.created_at);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_treasury_data(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
 if not exists(select 1 from public.admin_users where user_id=p_admin_id) then raise exception 'Administrator access required'; end if;
 select jsonb_build_object(
  'balances',coalesce((
   select jsonb_agg(jsonb_build_object('currency',c.currency,'balance',a.balance,'inflows',a.inflows,'outflows',a.outflows,'today_inflows',a.today_inflows,'today_outflows',a.today_outflows) order by c.currency)
   from (values ('USD'::text),('SYP'::text)) c(currency)
   cross join lateral (
    select
     coalesce(sum(case when e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in') then e.amount else -e.amount end),0) as balance,
     coalesce(sum(e.amount) filter(where e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in')),0) as inflows,
     coalesce(sum(e.amount) filter(where e.entry_type in ('capital_out','cash_out','transfer_out','correction_out')),0) as outflows,
     coalesce(sum(e.amount) filter(where e.created_at>=date_trunc('day',now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus' and e.entry_type in ('opening_balance','capital_in','cash_in','transfer_in','correction_in')),0) as today_inflows,
     coalesce(sum(e.amount) filter(where e.created_at>=date_trunc('day',now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus' and e.entry_type in ('capital_out','cash_out','transfer_out','correction_out')),0) as today_outflows
    from public.admin_treasury_entries e where e.currency=c.currency
   ) a
  ),'[]'::jsonb),
  'entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from
   (select id,entry_type,title,amount,currency,reference,notes,created_at from public.admin_treasury_entries order by created_at desc limit 150)x),'[]'::jsonb)
 ) into v_result;
 return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_update_customer_feedback(p_admin_id uuid, p_feedback_id uuid, p_status text, p_reply text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_existing public.customer_feedback%rowtype;
  v_updated public.customer_feedback%rowtype;
  v_reply text := nullif(btrim(coalesce(p_reply, '')), '');
  v_now timestamptz := now();
  v_notification_created boolean := false;
begin
  if p_admin_id is null or public.admin_is_user(p_admin_id) is distinct from true then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  if p_feedback_id is null or p_status is null or char_length(coalesce(p_reply,'')) > 2000 then
    raise exception 'invalid feedback update' using errcode = '22023';
  end if;
  select * into v_existing from public.customer_feedback where id = p_feedback_id for update;
  if not found then raise exception 'feedback not found' using errcode = 'P0002'; end if;

  if v_existing.feedback_type = 'review' then
    if p_status not in ('approved','rejected') then raise exception 'invalid review status' using errcode = '22023'; end if;
  elsif p_status not in ('pending','in_progress','completed','rejected') then
    raise exception 'invalid support status' using errcode = '22023';
  end if;

  update public.customer_feedback
  set status = p_status, admin_reply = v_reply, reviewed_at = v_now,
      reviewer_id = p_admin_id, updated_at = v_now
  where id = p_feedback_id returning * into v_updated;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'feedback_update','customer_feedback',p_feedback_id::text,
    jsonb_build_object('feedback_type',v_existing.feedback_type,'old_status',v_existing.status,
      'new_status',v_updated.status,'reply_changed',coalesce(v_existing.admin_reply,'') <> coalesce(v_updated.admin_reply,'')));

  v_notification_created := v_existing.feedback_type = 'support'
    and (v_existing.status is distinct from v_updated.status
      or coalesce(v_existing.admin_reply,'') is distinct from coalesce(v_updated.admin_reply,''));

  return jsonb_build_object('id',v_updated.id,'status',v_updated.status,
    'admin_reply',v_updated.admin_reply,'reviewed_at',v_updated.reviewed_at,
    'updated_at',v_updated.updated_at,'notification_created',v_notification_created);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_update_order_status(p_admin_id uuid, p_order_id uuid, p_new_status text, p_customer_message text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;
  if p_new_status not in ('pending','processing','awaiting_supplier','completed','rejected','cancelled') then
    raise exception 'Invalid order status';
  end if;
  if char_length(coalesce(p_customer_message,'')) > 500 then
    raise exception 'Customer message is too long';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = p_new_status then
    return jsonb_build_object('order_id',p_order_id,'status',p_new_status,'unchanged',true);
  end if;

  if p_new_status = 'completed' then
    select * into v_f
    from public.order_fulfillment
    where order_id = p_order_id
    for update;

    if not found
       or v_f.supplier_status <> 'completed'
       or v_f.dispatch_state <> 'succeeded'
       or v_f.supplier_total_cost is null
       or v_f.supplier_cost_currency not in ('USD','SYP')
       or coalesce(v_f.supplier_cost_exchange_rate,0) <= 0
       or (v_f.supplier_reference is null and char_length(btrim(coalesce(v_f.internal_notes,''))) < 10) then
      raise exception 'لا يمكن إكمال الطلب قبل توثيق نجاح الشحن وتكلفة الشراء والعملة وسعر الصرف ورقم العملية أو سبب عدم توفره.';
    end if;
    if coalesce(v_order.total_price_usd,0) <= 0 or coalesce(v_order.total_price_syp,0) <= 0 then
      raise exception 'سعر بيع الطلب غير مكتمل بالدولار والليرة؛ لم يتم إكمال الطلب.';
    end if;
  end if;

  update public.orders set status = p_new_status where id = p_order_id;
  insert into public.order_status_events(order_id,old_status,new_status,customer_message,changed_by)
  values(p_order_id,v_order.status,p_new_status,coalesce(btrim(p_customer_message),'') ,p_admin_id);
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'order_status_update','order',p_order_id::text,
    jsonb_build_object('old_status',v_order.status,'new_status',p_new_status));
  return jsonb_build_object('order_id',p_order_id,'status',p_new_status,'old_status',v_order.status);
end;
$function$;
CREATE OR REPLACE FUNCTION public.admin_update_pricing_policy(p_admin_id uuid, p_market_exchange_rate numeric, p_fx_buffer_percent numeric, p_product_markup_percent numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_settings public.store_settings%rowtype; v_commercial_rate numeric;
begin
 if p_admin_id is null or not exists(select 1 from public.admin_users where user_id=p_admin_id) then raise exception using errcode='42501',message='Administrator access required'; end if;
 if p_market_exchange_rate is null or p_market_exchange_rate<=0 or p_market_exchange_rate>100000000 or p_fx_buffer_percent is null or p_fx_buffer_percent<0 or p_fx_buffer_percent>25 or p_product_markup_percent is null or p_product_markup_percent<0 or p_product_markup_percent>100 then raise exception using errcode='22023',message='بيانات سياسة التسعير غير صحيحة.'; end if;
 update public.store_settings set market_exchange_rate=p_market_exchange_rate,fx_buffer_percent=p_fx_buffer_percent,product_markup_percent=p_product_markup_percent,pricing_updated_at=now(),pricing_updated_by=p_admin_id where id='main' returning * into v_settings;
 if not found then raise exception using errcode='P0002',message='إعدادات المتجر الرئيسية غير موجودة.'; end if;
 v_commercial_rate:=v_settings.market_exchange_rate*(1+v_settings.fx_buffer_percent/100);
 insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details) values(p_admin_id,'pricing_policy_updated','store_settings','main',jsonb_build_object('market_exchange_rate',v_settings.market_exchange_rate,'fx_buffer_percent',v_settings.fx_buffer_percent,'product_markup_percent',v_settings.product_markup_percent,'commercial_exchange_rate',v_commercial_rate));
 return jsonb_build_object('market_exchange_rate',v_settings.market_exchange_rate,'fx_buffer_percent',v_settings.fx_buffer_percent,'product_markup_percent',v_settings.product_markup_percent,'commercial_exchange_rate',v_commercial_rate,'updated_at',v_settings.pricing_updated_at,'updated_by',v_settings.pricing_updated_by);
end; $function$;
CREATE OR REPLACE FUNCTION public.admin_update_work_plan_status(p_task_id uuid, p_expected_status text, p_new_status text, p_admin_id uuid, p_approval_note text DEFAULT NULL::text)
 RETURNS baran_admin_work_plan
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
 declare
   changed public.baran_admin_work_plan;
 begin
   if p_new_status not in ('new','in_review','in_progress','blocked','completed') then
     raise exception 'Invalid work plan status';
   end if;
   if p_expected_status not in ('new','in_review','in_progress','blocked','completed') then
     raise exception 'Invalid expected status';
   end if;
   update public.baran_admin_work_plan
      set status = p_new_status,
          updated_by = p_admin_id,
          updated_at = now(),
          approval_note = case when p_approval_note is null then approval_note else left(p_approval_note,500) end,
          completed_at = case when p_new_status = 'completed' then now() else null end
    where id = p_task_id and status = p_expected_status
    returning * into changed;
   if not found then
     raise exception 'Task not found or status changed; reload the plan';
   end if;
   insert into public.admin_audit_log
     (admin_id, action, entity_type, entity_id, details)
   values
     (p_admin_id, 'admin_work_plan_status_changed', 'baran_admin_work_plan', changed.id::text,
      jsonb_build_object('task_code',changed.task_code,'title',changed.title,
        'previous_status',p_expected_status,'new_status',p_new_status,
        'approval_note',left(coalesce(p_approval_note,''),500)));
   return changed;
 end;
 $function$;
CREATE OR REPLACE FUNCTION public.baran_admin_announcement_action(p_admin_id uuid, p_action text, p_announcement_id uuid DEFAULT NULL::uuid, p_kind text DEFAULT NULL::text, p_title text DEFAULT NULL::text, p_body text DEFAULT NULL::text, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_row public.store_announcements%rowtype;
 v_count integer := 0;
 v_user record;
 v_audit_id uuid;
begin
 if p_admin_id is null or public.admin_is_user(p_admin_id) is distinct from true then
   raise exception 'administrator access required' using errcode='42501';
 end if;
 if p_action = 'create' then
   if p_kind not in ('maintenance','service_notice','service_restored')
      or p_title is null or char_length(btrim(p_title)) not between 2 and 120
      or p_body is null or char_length(btrim(p_body)) not between 1 and 500 then
     raise exception 'invalid announcement content' using errcode='22023';
   end if;
   insert into public.store_announcements(kind,title,body,status,created_by)
   values(p_kind,btrim(p_title),btrim(p_body),'draft',p_admin_id)
   returning * into v_row;
   insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
   values(p_admin_id,'safe_admin_action_completed','store_announcement',v_row.id::text,
     jsonb_build_object('status','draft_created','kind',v_row.kind,'title',v_row.title));
   return jsonb_build_object('success',true,'record',to_jsonb(v_row),'notification_count',0);
 elsif p_action = 'publish' then
   if p_announcement_id is null or p_expected_updated_at is null then
     raise exception 'announcement id and version required' using errcode='22023';
   end if;
   select * into v_row from public.store_announcements
   where id=p_announcement_id for update;
   if not found or v_row.status <> 'draft' or v_row.updated_at <> p_expected_updated_at then
     raise exception 'draft not found, changed, or already published' using errcode='40001';
   end if;
   insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
   values(p_admin_id,'safe_admin_action_requested','store_announcement',v_row.id::text,
     jsonb_build_object('status','publishing','before','draft','proposed','published','kind',v_row.kind,'title',v_row.title))
   returning id into v_audit_id;
   for v_user in
     select u.id from auth.users u
     where not coalesce(public.admin_is_user(u.id),false)
   loop
     insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
     values(v_user.id,'customer','store_announcement',v_row.title,v_row.body,'store_announcement',v_row.id);
     v_count := v_count + 1;
   end loop;
   update public.store_announcements
   set status='published',published_at=now(),updated_at=now(),notification_count=v_count
   where id=v_row.id returning * into v_row;
   update public.admin_audit_log
   set action='safe_admin_action_completed',
       details=jsonb_build_object('status','published','kind',v_row.kind,'title',v_row.title,'notification_count',v_count)
   where id=v_audit_id;
   return jsonb_build_object('success',true,'record',to_jsonb(v_row),'notification_count',v_count);
 else
   raise exception 'unsupported action' using errcode='22023';
 end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_catalog_readiness()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rate numeric;
  v_products jsonb;
  v_total integer;
  v_price_ready integer;
  v_supplier_ready integer;
begin
  select exchange_rate into v_rate
  from public.store_settings
  where id = 'main';

  with report as (
    select
      p.product_code,
      p.name,
      p.category,
      p.is_active,
      p.price_usd,
      p.price_syp,
      (p.price_usd is not null and p.price_usd > 0 and v_rate is not null and v_rate > 0) as price_ready,
      exists (
        select 1 from public.supplier_products sp
        where sp.product_id = p.id
      ) as has_mapping,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        where sp.product_id = p.id
      ) as has_active_supplier,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
      ) as has_sku_and_cost,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and c.create_order_path is not null
          and c.auth_secret_name is not null
      ) as has_api_ready,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        join private.baran_supplier_balance_snapshots b on b.supplier_id = s.id
        where sp.product_id = p.id
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and b.status = 'ok'
          and b.balance is not null
          and b.checked_at >= now() - interval '10 minutes'
      ) as has_recent_balance,
      exists (
        select 1
        from public.supplier_products sp
        join public.suppliers s on s.id = sp.supplier_id and s.is_active = true
        join private.baran_supplier_api_configs c on c.supplier_id = s.id
        join lateral (
          select b.balance, b.currency, b.status, b.checked_at
          from private.baran_supplier_balance_snapshots b
          where b.supplier_id = s.id
          order by b.checked_at desc
          limit 1
        ) b on true
        where sp.product_id = p.id
          and nullif(btrim(coalesce(sp.supplier_sku, '')), '') is not null
          and sp.unit_cost is not null and sp.unit_cost >= 0
          and c.integration_enabled = true
          and c.execution_enabled = true
          and c.connection_status = 'ready'
          and c.create_order_path is not null
          and c.auth_secret_name is not null
          and b.status = 'ok'
          and b.balance is not null
          and b.checked_at >= now() - interval '10 minutes'
          and case
            when sp.currency = b.currency then b.balance >= sp.unit_cost
            when sp.currency = 'USD' and b.currency = 'SYP' and v_rate > 0 then b.balance >= sp.unit_cost * v_rate
            when sp.currency = 'SYP' and b.currency = 'USD' and v_rate > 0 then b.balance >= sp.unit_cost / v_rate
            else false
          end
      ) as supplier_ready
    from public.products p
  )
  select
    count(*),
    count(*) filter (where price_ready),
    count(*) filter (where supplier_ready),
    coalesce(jsonb_agg(
      jsonb_build_object(
        'product_code', product_code,
        'name', name,
        'category', category,
        'active', is_active,
        'price_ready', price_ready,
        'price_usd', price_usd,
        'price_syp', price_syp,
        'has_mapping', has_mapping,
        'has_active_supplier', has_active_supplier,
        'has_sku_and_cost', has_sku_and_cost,
        'has_api_ready', has_api_ready,
        'has_recent_balance', has_recent_balance,
        'supplier_ready', supplier_ready,
        'fulfillment_gate_open', false,
        'launch_ready', false,
        'blockers', to_jsonb(array_remove(array[
          case when not is_active then 'المنتج غير مفعّل' end,
          case when not price_ready then 'سعر البيع بالدولار أو سعر الصرف غير معتمد' end,
          case when not has_mapping then 'لا يوجد ربط منتج بمورد' end,
          case when has_mapping and not has_active_supplier then 'لا يوجد مورد مفعّل لهذا المنتج' end,
          case when has_active_supplier and not has_sku_and_cost then 'رمز SKU أو تكلفة المورد ناقصة' end,
          case when has_sku_and_cost and not has_api_ready then 'إعداد API للمورد غير جاهز' end,
          case when has_api_ready and not has_recent_balance then 'لا يوجد فحص رصيد مورد ناجح خلال آخر 10 دقائق' end,
          case when has_recent_balance and not supplier_ready then 'رصيد المورد لا يغطي التكلفة أو العملة غير متوافقة' end,
          'بوابة التنفيذ مغلقة حتى اكتمال واختبار الإرسال والتحقق والاسترداد'
        ], null))
      ) order by product_code
    ), '[]'::jsonb)
  into v_total, v_price_ready, v_supplier_ready, v_products
  from report;

  return jsonb_build_object(
    'generated_at', now(),
    'exchange_rate_valid', coalesce(v_rate > 0, false),
    'total_products', coalesce(v_total, 0),
    'price_ready_products', coalesce(v_price_ready, 0),
    'supplier_ready_products', coalesce(v_supplier_ready, 0),
    'launch_ready_products', 0,
    'fulfillment_gate_open', false,
    'products', coalesce(v_products, '[]'::jsonb)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_prepare_homscard_integration(p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_actor_id is null or not exists(select 1 from public.admin_users where user_id=p_actor_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;

  select id into v_supplier_id from public.suppliers where lower(name)='homscard' and is_active=true limit 1;
  if v_supplier_id is null then raise exception 'HomsCard supplier is missing or inactive' using errcode='55000'; end if;

  select * into v_config from private.baran_supplier_api_configs where supplier_id=v_supplier_id for update;
  if not found then raise exception 'HomsCard API configuration is missing' using errcode='55000'; end if;
  if v_config.adapter_key <> 'homscard'
     or v_config.api_base_url is null or v_config.api_base_url !~ '^https://'
     or v_config.health_path is null or v_config.balance_path is null
     or v_config.auth_secret_name <> 'HOMSCARD_API_TOKEN'
     or v_config.auth_header_name <> 'api-token'
     or v_config.create_order_path is null or v_config.order_status_path is null then
    raise exception 'HomsCard API configuration is incomplete' using errcode='55000';
  end if;

  update private.baran_supplier_api_configs
     set integration_enabled=true, execution_enabled=false,
         connection_status='pending_credentials', last_error=null,
         updated_by=p_actor_id, updated_at=now()
   where supplier_id=v_supplier_id;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(v_supplier_id,'configuration','info',
    'تم تجهيز تكامل HomsCard للقراءة والفحص فقط؛ التنفيذ ما زال متوقفاً.',
    jsonb_build_object('integration_enabled',true,'execution_enabled',false,'actor_id',p_actor_id));

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_actor_id,'homscard_integration_prepare','supplier',v_supplier_id::text,
    jsonb_build_object('integration_enabled',true,'execution_enabled',false));

  return jsonb_build_object('success',true,'integration_enabled',true,
    'execution_enabled',false,'next_step','run_live_profile_check');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_promotions(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_code text;
  v_title text;
  v_type text;
  v_value numeric;
  v_currency text;
  v_products text[];
  v_result jsonb;
  v_status text;
begin
  if v_uid is null or not exists (select 1 from public.admin_users a where a.user_id = v_uid) then
    raise exception 'غير مصرح: هذا القسم للإدارة فقط';
  end if;

  if p_action = 'list' then
    select jsonb_build_object(
      'coupons', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.store_coupons c), '[]'::jsonb),
      'campaigns', coalesce((select jsonb_agg(to_jsonb(m) order by m.priority, m.created_at desc) from public.store_campaigns m), '[]'::jsonb),
      'products', coalesce((select jsonb_agg(jsonb_build_object('product_code',p.product_code,'name',p.name,'category',p.category) order by p.sort_order,p.name) from public.products p where p.is_active = true), '[]'::jsonb)
    ) into v_result;
    return v_result;
  elsif p_action = 'save_coupon' then
    v_code := upper(trim(coalesce(p_payload->>'code','')));
    v_title := trim(coalesce(p_payload->>'title',''));
    v_type := coalesce(p_payload->>'discount_type','');
    v_value := nullif(p_payload->>'discount_value','')::numeric;
    v_currency := nullif(p_payload->>'currency','');
    if v_code !~ '^[A-Z0-9_-]{3,24}$' then raise exception 'رمز الكوبون يجب أن يكون 3 إلى 24 حرفاً أو رقماً'; end if;
    if length(v_title) < 2 or length(v_title) > 100 then raise exception 'اسم الكوبون غير صالح'; end if;
    if v_type not in ('percent','fixed') or v_value is null or v_value <= 0 then raise exception 'نوع أو قيمة الخصم غير صالحة'; end if;
    if v_type = 'percent' and v_value > 50 then raise exception 'الخصم النسبي لا يمكن أن يتجاوز 50%%'; end if;
    if v_type = 'fixed' and (v_currency not in ('USD','SYP') or v_value > 100000000) then raise exception 'عملة أو قيمة الخصم الثابت غير صالحة'; end if;
    if v_type = 'percent' then v_currency := null; end if;
    select coalesce(array_agg(value), '{}'::text[]) into v_products
      from jsonb_array_elements_text(coalesce(p_payload->'product_codes','[]'::jsonb));
    if coalesce(jsonb_array_length(p_payload->'product_codes'),0) = 0 then raise exception 'اختر منتجاً واحداً على الأقل'; end if;
    if exists (select 1 from unnest(v_products) x where not exists (select 1 from public.products p where p.product_code=x and p.is_active=true)) then
      raise exception 'يوجد منتج غير موجود أو غير فعال ضمن الاختيار';
    end if;
    insert into public.store_coupons(code,title,description,discount_type,discount_value,currency,product_codes,min_order_amount,starts_at,ends_at,max_redemptions,per_user_limit,is_active,created_by)
    values(v_code,v_title,left(coalesce(p_payload->>'description',''),500),v_type,v_value,v_currency,v_products,
      greatest(coalesce(nullif(p_payload->>'min_order_amount','')::numeric,0),0),
      nullif(p_payload->>'starts_at','')::timestamptz,nullif(p_payload->>'ends_at','')::timestamptz,
      nullif(p_payload->>'max_redemptions','')::integer,greatest(1,least(100,coalesce(nullif(p_payload->>'per_user_limit','')::integer,1))),
      false,v_uid)
    returning id into v_id;
    return jsonb_build_object('ok',true,'id',v_id,'is_active',false,'message','تم حفظ الكوبون كمسودة غير مفعّلة');
  elsif p_action = 'save_campaign' then
    v_title := trim(coalesce(p_payload->>'title',''));
    if length(v_title) < 3 or length(v_title) > 120 then raise exception 'عنوان العرض يجب أن يكون بين 3 و120 حرفاً'; end if;
    select coalesce(array_agg(value), '{}'::text[]) into v_products
      from jsonb_array_elements_text(coalesce(p_payload->'product_codes','[]'::jsonb));
    if coalesce(jsonb_array_length(p_payload->'product_codes'),0) = 0 then raise exception 'اختر منتجاً واحداً على الأقل'; end if;
    if exists (select 1 from unnest(v_products) x where not exists (select 1 from public.products p where p.product_code=x and p.is_active=true)) then
      raise exception 'يوجد منتج غير موجود أو غير فعال ضمن الاختيار';
    end if;
    insert into public.store_campaigns(title,description,badge_text,product_codes,starts_at,ends_at,status,priority,created_by)
    values(v_title,left(coalesce(p_payload->>'description',''),500),left(coalesce(nullif(p_payload->>'badge_text',''),'عرض'),30),v_products,
      nullif(p_payload->>'starts_at','')::timestamptz,nullif(p_payload->>'ends_at','')::timestamptz,
      'draft',greatest(1,least(9999,coalesce(nullif(p_payload->>'priority','')::integer,100))),v_uid)
    returning id into v_id;
    return jsonb_build_object('ok',true,'id',v_id,'status','draft','message','تم حفظ العرض كمسودة');
  elsif p_action = 'campaign_status' then
    v_id := nullif(p_payload->>'id','')::uuid;
    v_status := p_payload->>'status';
    if v_id is null or v_status not in ('draft','published','paused') then raise exception 'حالة العرض غير صالحة'; end if;
    update public.store_campaigns set status=v_status,updated_at=now() where id=v_id;
    if not found then raise exception 'العرض غير موجود'; end if;
    return jsonb_build_object('ok',true,'id',v_id,'status',v_status);
  else
    raise exception 'عملية غير مدعومة';
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_record_manual_fulfillment(p_admin_id uuid, p_order_id uuid, p_reference text, p_status text, p_notes text, p_unit_cost numeric, p_cost_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_rate numeric;
  v_total_cost numeric(18,4);
  v_dispatch_state text;
  v_refund_status text;
  v_result public.order_fulfillment%rowtype;
begin
  if not exists (select 1 from public.admin_users where user_id = p_admin_id) then
    raise exception 'Administrator access required';
  end if;
  if p_status not in ('not_sent','processing','completed','failed') then
    raise exception 'Invalid manual fulfilment status';
  end if;
  if char_length(coalesce(p_reference,'')) > 160
     or char_length(coalesce(p_notes,'')) > 2000 then
    raise exception 'Manual fulfilment reference or notes are too long';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'Purchase cost cannot be negative';
  end if;
  if p_unit_cost is not null and p_cost_currency not in ('USD','SYP') then
    raise exception 'Purchase cost currency must be USD or SYP';
  end if;
  if p_unit_cost is null and p_cost_currency is not null then
    raise exception 'Purchase cost currency cannot be set without a cost';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'This order is closed and cannot be changed through manual fulfilment';
  end if;

  if p_status = 'completed' and
     (p_unit_cost is null or
      (nullif(btrim(coalesce(p_reference,'')),'') is null and
       char_length(btrim(coalesce(p_notes,''))) < 10)) then
    raise exception 'Completion requires actual purchase cost and transaction reference or a documented reason';
  end if;

  v_rate := null;
  v_total_cost := null;
  if p_unit_cost is not null then
    v_rate := coalesce(v_order.exchange_rate,0);
    if v_rate <= 0 then
      select exchange_rate into v_rate
      from public.store_settings
      where id='main';
    end if;
    if coalesce(v_rate,0) <= 0 then
      raise exception 'A valid exchange rate is required to record purchase cost';
    end if;
    v_total_cost := round(p_unit_cost * v_order.quantity,4);
  end if;

  v_dispatch_state := case
    when p_status='completed' then 'succeeded'
    when p_status='failed' then 'failed'
    when p_status='processing' then 'awaiting_result'
    else 'not_queued'
  end;
  v_refund_status := case when p_status='failed' then 'pending' else 'not_required' end;

  insert into public.order_fulfillment(
    order_id,supplier_id,supplier_reference,supplier_status,internal_notes,
    supplier_unit_cost,supplier_total_cost,supplier_cost_currency,supplier_cost_exchange_rate,
    dispatch_state,refund_status,failure_reason,updated_by,updated_at
  ) values (
    p_order_id,null,nullif(btrim(coalesce(p_reference,'')),''),
    p_status,btrim(coalesce(p_notes,'')),
    p_unit_cost,v_total_cost,case when p_unit_cost is null then null else p_cost_currency end,v_rate,
    v_dispatch_state,v_refund_status,
    case when p_status='failed' then coalesce(nullif(btrim(coalesce(p_notes,'')),''),'تم تأكيد فشل الشحن') else null end,
    p_admin_id,now()
  )
  on conflict(order_id) do update set
    supplier_id=null,
    supplier_reference=excluded.supplier_reference,
    supplier_status=excluded.supplier_status,
    internal_notes=excluded.internal_notes,
    supplier_unit_cost=excluded.supplier_unit_cost,
    supplier_total_cost=excluded.supplier_total_cost,
    supplier_cost_currency=excluded.supplier_cost_currency,
    supplier_cost_exchange_rate=excluded.supplier_cost_exchange_rate,
    dispatch_state=excluded.dispatch_state,
    refund_status=excluded.refund_status,
    failure_reason=excluded.failure_reason,
    updated_by=excluded.updated_by,
    updated_at=excluded.updated_at
  returning * into v_result;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(
    p_admin_id,'manual_order_fulfillment_update','order',p_order_id::text,
    jsonb_build_object(
      'status',p_status,
      'reference',nullif(btrim(coalesce(p_reference,'')),''),
      'unit_cost',p_unit_cost,
      'total_cost',v_total_cost,
      'cost_currency',case when p_unit_cost is null then null else p_cost_currency end,
      'exchange_rate',v_rate,
      'reference_exception_reason',case when nullif(btrim(coalesce(p_reference,'')),'') is null then btrim(coalesce(p_notes,'')) else null end
    )
  );

  return jsonb_build_object(
    'order_id',v_result.order_id,
    'status',v_result.supplier_status,
    'reference',v_result.supplier_reference,
    'unit_cost',v_result.supplier_unit_cost,
    'total_cost',v_result.supplier_total_cost,
    'cost_currency',v_result.supplier_cost_currency,
    'exchange_rate',v_result.supplier_cost_exchange_rate,
    'updated_at',v_result.updated_at
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_save_supplier_api_config(p_admin_id uuid, p_supplier_id uuid, p_adapter_key text, p_api_base_url text, p_health_path text, p_balance_path text, p_create_order_path text, p_order_status_path text, p_auth_secret_name text, p_auth_header_name text, p_auth_prefix text, p_low_balance_threshold numeric, p_balance_currency text, p_integration_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row private.baran_supplier_api_configs%rowtype;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_supplier_id is null or not exists(select 1 from public.suppliers where id=p_supplier_id and lower(btrim(name))='homscard') then
    raise exception 'المورد المعتمد غير موجود' using errcode='P0002';
  end if;
  if p_adapter_key is distinct from 'homscard' then
    raise exception 'الموصل الوحيد المعتمد هو HomsCard' using errcode='22023';
  end if;
  if p_api_base_url is not null and (p_api_base_url !~ '^https://' or length(p_api_base_url)>500) then
    raise exception 'يجب أن يكون عنوان API آمناً ويبدأ بـ HTTPS' using errcode='22023';
  end if;
  if p_auth_secret_name is not null and p_auth_secret_name !~ '^[A-Z][A-Z0-9_]{2,99}$' then
    raise exception 'اسم سر الاتصال غير صالح' using errcode='22023';
  end if;
  if p_auth_header_name is null or p_auth_header_name !~ '^[A-Za-z0-9-]{1,64}$' then
    raise exception 'اسم ترويسة المصادقة غير صالح' using errcode='22023';
  end if;
  if p_auth_prefix is null or length(p_auth_prefix)>40 then
    raise exception 'بادئة المصادقة غير صالحة' using errcode='22023';
  end if;
  if p_low_balance_threshold is null or p_low_balance_threshold<0 or p_low_balance_threshold>100000000000 then
    raise exception 'حد تنبيه الرصيد غير صالح' using errcode='22023';
  end if;
  if p_balance_currency not in ('USD','SYP') then
    raise exception 'عملة الرصيد غير صالحة' using errcode='22023';
  end if;
  if exists(select 1 from unnest(array[p_health_path,p_balance_path,p_create_order_path,p_order_status_path]) x
            where x is not null and (x ~ '^https?://' or x ~ '\.\.' or length(x)>240)) then
    raise exception 'مسارات API يجب أن تكون نسبية وآمنة' using errcode='22023';
  end if;
  insert into private.baran_supplier_api_configs(
    supplier_id,adapter_key,api_base_url,health_path,balance_path,create_order_path,order_status_path,
    auth_secret_name,auth_header_name,auth_prefix,low_balance_threshold,balance_currency,
    integration_enabled,execution_enabled,connection_status,updated_by,updated_at
  ) values (
    p_supplier_id,'homscard',nullif(btrim(p_api_base_url),''),nullif(btrim(p_health_path),''),
    nullif(btrim(p_balance_path),''),nullif(btrim(p_create_order_path),''),
    nullif(btrim(p_order_status_path),''),nullif(btrim(p_auth_secret_name),''),
    p_auth_header_name,p_auth_prefix,p_low_balance_threshold,p_balance_currency,
    coalesce(p_integration_enabled,false),false,
    case when coalesce(p_integration_enabled,false) then 'pending_credentials' else 'disabled' end,
    p_admin_id,now()
  ) on conflict(supplier_id) do update set
    adapter_key='homscard',api_base_url=excluded.api_base_url,health_path=excluded.health_path,
    balance_path=excluded.balance_path,create_order_path=excluded.create_order_path,
    order_status_path=excluded.order_status_path,auth_secret_name=excluded.auth_secret_name,
    auth_header_name=excluded.auth_header_name,auth_prefix=excluded.auth_prefix,
    low_balance_threshold=excluded.low_balance_threshold,balance_currency=excluded.balance_currency,
    integration_enabled=excluded.integration_enabled,execution_enabled=false,
    connection_status=excluded.connection_status,last_error=null,updated_by=p_admin_id,updated_at=now()
  returning * into v_row;
  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(p_supplier_id,'configuration','info','تم حفظ إعدادات HomsCard؛ التنفيذ يبقى محكوماً ببوابة الجاهزية.',
    jsonb_build_object('adapter_key','homscard','integration_enabled',p_integration_enabled,'execution_enabled',false));
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'supplier_api_config_save','supplier',p_supplier_id::text,
    jsonb_build_object('adapter_key','homscard','integration_enabled',p_integration_enabled,'execution_enabled',false));
  return jsonb_build_object('supplier_id',v_row.supplier_id,'connection_status',v_row.connection_status,
    'integration_enabled',v_row.integration_enabled,'execution_enabled',v_row.execution_enabled,
    'auth_secret_name',v_row.auth_secret_name);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_set_freefire_launch(p_enabled boolean, p_actor_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_supplier_id uuid;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance private.baran_supplier_balance_snapshots%rowtype;
  v_verified_count integer;
  v_reason text := btrim(coalesce(p_reason,''));
  v_store_enabled boolean;
  v_supplier_enabled boolean;
  v_game_enabled boolean;
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_actor_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.admin_users WHERE user_id=p_actor_id) THEN
    RAISE EXCEPTION 'Administrator access required' USING errcode='42501';
  END IF;
  IF length(v_reason)<5 OR length(v_reason)>500 THEN
    RAISE EXCEPTION 'A reason of 5-500 characters is required' USING errcode='22023';
  END IF;

  SELECT id INTO v_supplier_id FROM public.suppliers
   WHERE lower(name)='homscard' AND is_active=true LIMIT 1;
  IF v_supplier_id IS NULL THEN RAISE EXCEPTION 'HomsCard supplier is missing or inactive' USING errcode='55000'; END IF;

  SELECT * INTO v_config FROM private.baran_supplier_api_configs
   WHERE supplier_id=v_supplier_id;
  IF NOT FOUND OR NOT v_config.integration_enabled
     OR v_config.adapter_key<>'homscard'
     OR v_config.auth_secret_name<>'HOMSCARD_API_TOKEN'
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.execution_enabled IS NOT TRUE THEN
    RAISE EXCEPTION 'Launch blocked: HomsCard integration or order execution is not ready' USING errcode='55000';
  END IF;

  IF p_enabled THEN
    IF v_config.last_balance_check_at IS NULL
       OR v_config.last_balance_check_at < now()-interval '7 minutes'
       OR v_config.last_balance IS NULL
       OR v_config.balance_currency<>'USD'
       OR v_config.last_balance<=v_config.low_balance_threshold THEN
      RAISE EXCEPTION 'Launch blocked: latest five-minute HomsCard balance poll is stale or below threshold' USING errcode='55000';
    END IF;

    SELECT * INTO v_balance
    FROM private.baran_supplier_balance_snapshots
    WHERE supplier_id=v_supplier_id
    ORDER BY checked_at DESC LIMIT 1;
    IF NOT FOUND OR v_balance.status<>'ok' OR v_balance.currency<>'USD'
       OR v_balance.balance<=v_balance.threshold
       OR v_balance.checked_at < now()-interval '7 minutes' THEN
      RAISE EXCEPTION 'Launch blocked: latest successful HomsCard balance snapshot is not fresh and safe' USING errcode='55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.baran_homscard_catalog_sync_runs
      WHERE status='success' AND completed_at>=now()-interval '35 minutes'
        AND product_count>0
    ) THEN
      RAISE EXCEPTION 'Launch blocked: latest full HomsCard reseller catalog sync is not recent and successful' USING errcode='55000';
    END IF;

    SELECT enabled INTO v_store_enabled FROM private.baran_purchase_controls
     WHERE scope='store' AND scope_key='checkout';
    SELECT enabled INTO v_supplier_enabled FROM private.baran_purchase_controls
     WHERE scope='supplier' AND scope_key='homscard';
    SELECT enabled INTO v_game_enabled FROM private.baran_purchase_controls
     WHERE scope='game' AND scope_key='freefire';
    IF v_store_enabled IS DISTINCT FROM true OR v_supplier_enabled IS DISTINCT FROM true
       OR v_game_enabled IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Launch blocked: store, HomsCard, or Free Fire master control is closed' USING errcode='55000';
    END IF;

    WITH approved(sku,product_code) AS (
      VALUES
        ('1621','HOMSCARD_1621'),('1622','HOMSCARD_1622'),
        ('1623','HOMSCARD_1623'),('1624','HOMSCARD_1624'),
        ('1625','HOMSCARD_1625')
    ),
    latest_audit AS (
      SELECT DISTINCT ON (ai.product_id)
        ai.product_id,ai.page_status,ai.updated_at,ai.product_data,ai.page_data
      FROM public.baran_homscard_audit_items ai
      WHERE ai.product_id IN ('1621','1622','1623','1624','1625')
      ORDER BY ai.product_id,ai.updated_at DESC
    )
    SELECT count(*) INTO v_verified_count
    FROM approved a
    JOIN latest_audit la ON la.product_id=a.sku
    JOIN public.supplier_products sp
      ON sp.supplier_id=v_supplier_id AND sp.supplier_sku=a.sku
    JOIN public.products p ON p.id=sp.product_id AND p.product_code=a.product_code
    JOIN public.baran_homscard_catalog_cache c ON c.product_id=a.sku
    JOIN public.baran_homscard_import_registry r
      ON r.supplier_id=v_supplier_id AND r.supplier_sku=a.sku AND r.product_id=p.id
    JOIN public.store_settings ss ON ss.id='main'
    WHERE la.page_status='success'
      AND la.updated_at>=now()-interval '24 hours'
      AND la.product_data->>'product_type'='package'
      AND coalesce((la.product_data->>'available')::boolean,false)=true
      AND abs((la.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      AND jsonb_typeof(la.product_data->'params')='array'
      AND jsonb_array_length(la.product_data->'params')=1
      AND la.product_data->'params'->>0='Player ID'
      AND coalesce(la.page_data->>'text','') ILIKE '%Player ID%'
      AND coalesce(la.page_data->>'text','') ILIKE '%تسليم فوري%'
      AND coalesce(la.page_data->>'text','') NOT ILIKE '%تنفيذ يدوي%'
      AND coalesce(la.page_data->>'text','') NOT ILIKE '%كود جاهز%'
      AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
      AND jsonb_typeof(sp.input_schema)='array'
      AND jsonb_array_length(sp.input_schema)=1
      AND coalesce(sp.input_schema->0->>'label','')='Player ID'
      AND coalesce((sp.input_schema->0->>'required')::boolean,false)=true
      AND p.category='game' AND p.catalog_group='homscard_fixed'
      AND p.is_active=true AND p.catalog_visible=true
      AND round(sp.unit_cost*(1+coalesce(p.markup_percent,ss.product_markup_percent)/100),2)=p.price_usd
      AND round(p.price_usd*(ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100),2)=p.price_syp
      AND c.is_present=true AND c.last_seen_at>=now()-interval '60 minutes'
      AND coalesce((c.product_data->>'available')::boolean,false)=true
      AND abs((c.product_data->>'price')::numeric-sp.unit_cost)<0.000001
      AND r.classification_status='classified' AND r.supplier_available=true
      AND r.pricing_ready=true AND r.delivery_ready=true AND r.input_ready=true
      AND r.admin_enabled=true AND r.admin_stopped=false AND r.sale_enabled=true;

    IF v_verified_count<>5 THEN
      RAISE EXCEPTION 'Launch blocked: new Free Fire packages failed live source, page, mapping, price, input, or registry checks; verified %/5',v_verified_count
        USING errcode='55000';
    END IF;
  END IF;

  UPDATE public.products
  SET is_active=p_enabled,catalog_visible=p_enabled,updated_at=now()
  WHERE product_code IN ('HOMSCARD_1621','HOMSCARD_1622','HOMSCARD_1623','HOMSCARD_1624','HOMSCARD_1625')
    AND catalog_group='homscard_fixed';

  UPDATE private.baran_purchase_controls
  SET enabled=p_enabled,
      note=CASE WHEN p_enabled THEN v_reason ELSE 'تم إيقاف باقات Free Fire الجديدة من لوحة التحكم.' END,
      updated_by=p_actor_id,updated_at=now()
  WHERE scope='product' AND scope_key IN ('1621','1622','1623','1624','1625');

  UPDATE private.baran_purchase_controls
  SET enabled=false,note='SKU قديم متقاعد؛ استخدم معرّفات Free Fire الجديدة 1621-1625.',
      updated_by=p_actor_id,updated_at=now()
  WHERE scope='product' AND scope_key IN ('92','93','94','95','96');

  INSERT INTO private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  VALUES(v_supplier_id,'configuration',CASE WHEN p_enabled THEN 'info' ELSE 'warning' END,
    CASE WHEN p_enabled THEN 'تم اعتماد باقات Free Fire الجديدة الخمس من HomsCard'
         ELSE 'تم إيقاف باقات Free Fire الجديدة الخمس' END,
    jsonb_build_object('enabled',p_enabled,'reason',v_reason,'actor_id',p_actor_id,
      'verified_products',CASE WHEN p_enabled THEN 5 ELSE 0 END,
      'supplier_execution_flag_changed',false,
      'retired_legacy_skus',jsonb_build_array('92','93','94','95','96'),
      'active_skus',jsonb_build_array('1621','1622','1623','1624','1625')));

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(p_actor_id,CASE WHEN p_enabled THEN 'homscard_freefire_new_catalog_launch' ELSE 'homscard_freefire_new_catalog_stop' END,
    'supplier',v_supplier_id::text,jsonb_build_object('enabled',p_enabled,'reason',v_reason,
      'product_codes',jsonb_build_array('HOMSCARD_1621','HOMSCARD_1622','HOMSCARD_1623','HOMSCARD_1624','HOMSCARD_1625'),
      'legacy_codes_retired',jsonb_build_array('FREEFIRE_ROBOT_110','FREEFIRE_ROBOT_210','FREEFIRE_ROBOT_583','FREEFIRE_ROBOT_1188','FREEFIRE_ROBOT_2420')));

  RETURN jsonb_build_object('success',true,'enabled',p_enabled,'freefire_products',5,
    'active_skus',jsonb_build_array('1621','1622','1623','1624','1625'),
    'retired_legacy_skus',jsonb_build_array('92','93','94','95','96'),
    'supplier_execution_flag_changed',false,'pubg_enabled',false,'jawaker_enabled',false,
    'reason',v_reason);
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_shamcash_control_data(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
AS $function$
declare
  v_control record;
  v_event_count integer;
  v_review_count integer;
  v_last_event timestamptz;
begin
  if not exists (select 1 from public.admin_users a where a.user_id = p_admin_id) then
    raise exception 'administrator access required';
  end if;

  select c.integration_enabled, c.auto_credit_enabled, c.environment,
         c.max_single_amount, c.daily_amount_limit, c.daily_syp_limit,
         c.daily_usd_limit, c.updated_at, c.last_verified_at, c.last_error_code
    into v_control
    from private.baran_payment_provider_controls c
   where c.provider_key = 'sham_cash'
   limit 1;

  select count(*)::integer,
         count(*) filter (where e.processing_status = 'review_required')::integer,
         max(e.received_at)
    into v_event_count, v_review_count, v_last_event
    from private.baran_payment_events e
   where e.provider_key = 'sham_cash';

  return jsonb_build_object(
    'integration_enabled', coalesce(v_control.integration_enabled, false),
    'auto_credit_enabled', coalesce(v_control.auto_credit_enabled, false),
    'environment', coalesce(v_control.environment, 'unconfigured'),
    'max_single_amount', v_control.max_single_amount,
    'daily_amount_limit', v_control.daily_amount_limit,
    'daily_syp_limit', v_control.daily_syp_limit,
    'daily_usd_limit', v_control.daily_usd_limit,
    'updated_at', v_control.updated_at,
    'last_verified_at', v_control.last_verified_at,
    'last_error_code', v_control.last_error_code,
    'webhook_event_count', coalesce(v_event_count, 0),
    'review_required_count', coalesce(v_review_count, 0),
    'last_webhook_received_at', v_last_event,
    'test_account_only', true
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_storefront_manager(p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_parent uuid;
  v_category uuid;
  v_product_code text;
  v_product_id uuid;
  v_visible boolean;
  v_id uuid;
begin
  if v_uid is null or not exists (select 1 from public.admin_users a where a.user_id = v_uid) then
    raise exception 'غير مصرح: إدارة أقسام المتجر للمدير فقط';
  end if;

  if p_action = 'list' then
    return jsonb_build_object(
      'categories', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'name', c.name, 'parent_id', c.parent_id,
          'sort_order', c.sort_order, 'is_active', c.is_active
        ) order by c.sort_order, c.name)
        from public.storefront_categories c
      ), '[]'::jsonb),
      'products', coalesce((
        select jsonb_agg(jsonb_build_object(
          'product_id', p.id, 'product_code', p.product_code, 'name', p.name,
          'supplier_sku', sp.supplier_sku,
          'supplier_category', (select c.product_data->>'category' from public.baran_homscard_catalog_cache c
            where c.product_id=sp.supplier_sku and c.is_present=true order by c.last_seen_at desc limit 1),
          'local_category', p.category,
          'catalog_group', p.catalog_group, 'is_active', p.is_active,
          'catalog_visible', p.catalog_visible,
          'category_id', pl.category_id, 'placement_visible', pl.is_visible
        ) order by p.sort_order, p.name)
        from public.products p
        join public.supplier_products sp on sp.product_id = p.id and sp.is_preferred = true
        join public.suppliers s on s.id = sp.supplier_id and lower(s.name) = 'homscard'
        left join public.product_storefront_placements pl on pl.product_id = p.id
        where p.catalog_group in ('homscard_fixed','homscard_variable')
      ), '[]'::jsonb)
    );
  elsif p_action = 'save_category' then
    v_name := btrim(coalesce(p_payload->>'name',''));
    v_parent := nullif(p_payload->>'parent_id','')::uuid;
    v_id := nullif(p_payload->>'id','')::uuid;
    if char_length(v_name) < 2 or char_length(v_name) > 60 then
      raise exception 'اسم القسم يجب أن يكون بين حرفين و60 حرفاً';
    end if;
    if v_parent is not null and not exists (
      select 1 from public.storefront_categories c where c.id=v_parent and c.parent_id is null and c.is_active=true
    ) then raise exception 'القسم الرئيسي غير صالح؛ الأقسام الفرعية لا تقبل مستوى ثالثاً'; end if;
    if v_id is null then
      insert into public.storefront_categories(name,parent_id,sort_order,created_by)
      values(v_name,v_parent,greatest(-10000,least(10000,coalesce(nullif(p_payload->>'sort_order','')::integer,100))),v_uid)
      returning id into v_id;
    else
      update public.storefront_categories set name=v_name,parent_id=v_parent,
        sort_order=greatest(-10000,least(10000,coalesce(nullif(p_payload->>'sort_order','')::integer,sort_order))),
        updated_at=now()
      where id=v_id and (parent_id is null or not exists (
        select 1 from public.storefront_categories child where child.parent_id=v_id
      ));
      if not found then raise exception 'القسم غير موجود أو لا يمكن تغيير مستواه مع وجود أقسام فرعية'; end if;
    end if;
    return jsonb_build_object('ok',true,'id',v_id);
  elsif p_action = 'category_status' then
    v_id := nullif(p_payload->>'id','')::uuid;
    if v_id is null then raise exception 'معرّف القسم غير صالح'; end if;
    update public.storefront_categories set is_active=coalesce((p_payload->>'is_active')::boolean,false),updated_at=now()
      where id=v_id;
    if not found then raise exception 'القسم غير موجود'; end if;
    return jsonb_build_object('ok',true,'id',v_id);
  elsif p_action = 'place_product' then
    v_product_code := btrim(coalesce(p_payload->>'product_code',''));
    v_category := nullif(p_payload->>'category_id','')::uuid;
    v_visible := coalesce((p_payload->>'is_visible')::boolean,true);
    select p.id into v_product_id
      from public.products p
      join public.supplier_products sp on sp.product_id=p.id and sp.is_preferred=true
      join public.suppliers s on s.id=sp.supplier_id and lower(s.name)='homscard'
      where p.product_code=v_product_code and p.catalog_group in ('homscard_fixed','homscard_variable');
    if v_product_id is null then raise exception 'المنتج غير معتمد محلياً أو لا يملك ربط HomsCard مفضلاً بعد'; end if;
    if v_category is not null and not exists (
      select 1 from public.storefront_categories c where c.id=v_category and c.is_active=true
    ) then raise exception 'اختر قسماً نشطاً من المتجر'; end if;
    if v_category is null then
      delete from public.product_storefront_placements where product_id=v_product_id;
    else
      insert into public.product_storefront_placements(product_id,category_id,is_visible,created_by)
      values(v_product_id,v_category,v_visible,v_uid)
      on conflict (product_id) do update set category_id=excluded.category_id,is_visible=excluded.is_visible,updated_at=now();
    end if;
    return jsonb_build_object('ok',true,'product_code',v_product_code,'category_id',v_category,'is_visible',v_visible);
  else
    raise exception 'عملية إدارة أقسام المتجر غير مدعومة';
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_supplier_integration_data(p_admin_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;

  select jsonb_build_object(
    'configs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'supplier_id',c.supplier_id,'adapter_key',c.adapter_key,'api_base_url',c.api_base_url,
        'health_path',c.health_path,'balance_path',c.balance_path,'create_order_path',c.create_order_path,
        'order_status_path',c.order_status_path,'auth_secret_name',c.auth_secret_name,
        'auth_header_name',c.auth_header_name,'auth_prefix',c.auth_prefix,
        'low_balance_threshold',c.low_balance_threshold,'balance_currency',c.balance_currency,
        'integration_enabled',c.integration_enabled,'execution_enabled',c.execution_enabled,
        'connection_status',c.connection_status,'last_health_check_at',c.last_health_check_at,
        'last_balance_check_at',c.last_balance_check_at,'last_balance',c.last_balance,
        'last_error',c.last_error,'updated_at',c.updated_at
      )) from private.baran_supplier_api_configs c
    ),'[]'::jsonb),
    'attempts', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (select id,order_id,supplier_id,attempt_number,attempt_status,supplier_reference,
                   http_status,error_code,error_message,started_at,completed_at,created_at
            from private.baran_supplier_order_attempts order by created_at desc limit 100) a
    ),'[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(to_jsonb(e) order by e.created_at desc)
      from (select id,supplier_id,order_id,event_type,severity,message,details,created_at
            from private.baran_supplier_events order by created_at desc limit 100) e
    ),'[]'::jsonb),
    'balances', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.checked_at desc)
      from (select id,supplier_id,balance,currency,threshold,status,checked_at,details
            from private.baran_supplier_balance_snapshots order by checked_at desc limit 50) b
    ),'[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_supplier_simulation(p_admin_id uuid, p_supplier_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_missing text[] := array[]::text[];
  v_supplier_name text;
begin
  if not exists(select 1 from public.admin_users where user_id=p_admin_id) then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  select name into v_supplier_name from public.suppliers where id=p_supplier_id and is_active=true;
  if not found then raise exception 'المورد غير موجود أو متوقف' using errcode='P0002'; end if;
  select * into v_config from private.baran_supplier_api_configs where supplier_id=p_supplier_id;
  if not found then
    insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
    values(p_supplier_id,'simulation','warning','فشل الفحص التجريبي: لم يتم حفظ إعدادات API بعد',
      jsonb_build_object('real_connection',false));
    return jsonb_build_object('success',false,'simulation_only',true,'real_connection',false,
      'message','لم يتم إعداد اتصال API بعد.','missing_fields',jsonb_build_array('api_base_url','auth_secret_name','balance_path','create_order_path','order_status_path'));
  end if;
  if v_config.api_base_url is null then v_missing:=array_append(v_missing,'api_base_url'); end if;
  if v_config.auth_secret_name is null then v_missing:=array_append(v_missing,'auth_secret_name'); end if;
  if v_config.balance_path is null then v_missing:=array_append(v_missing,'balance_path'); end if;
  if v_config.create_order_path is null then v_missing:=array_append(v_missing,'create_order_path'); end if;
  if v_config.order_status_path is null then v_missing:=array_append(v_missing,'order_status_path'); end if;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(p_supplier_id,'simulation',case when cardinality(v_missing)=0 then 'warning' else 'info' end,
    'تم إجراء فحص إعدادات محلي فقط دون الاتصال بالمورد أو إرسال طلب',
    jsonb_build_object('real_connection',false,'missing_fields',to_jsonb(v_missing),
      'adapter_key',v_config.adapter_key,'integration_enabled',v_config.integration_enabled,
      'execution_enabled',v_config.execution_enabled));

  return jsonb_build_object('success',cardinality(v_missing)=0,'simulation_only',true,
    'real_connection',false,'execution_enabled',false,'supplier_name',v_supplier_name,
    'missing_fields',to_jsonb(v_missing),
    'message',case when cardinality(v_missing)=0
      then 'الإعدادات الأساسية مكتملة شكلياً. يلزم تنفيذ موصل المورد واختبار API الحقيقي قبل التفعيل.'
      else 'الفحص المحلي اكتشف حقولاً ناقصة. لم يتم الاتصال بالمورد.' end);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_wallet_advance(p_user_id uuid, p_amount numeric, p_currency text, p_note text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_advance public.admin_wallet_advances%rowtype;
  v_tx public.wallet_transactions%rowtype;
  v_fin public.admin_finance_entries%rowtype;
  v_balance numeric;
begin
  if not exists(select 1 from public.admin_users where user_id=v_admin) then
    raise exception 'Admin authorization missing' using errcode='42501';
  end if;
  if p_amount is null or p_amount<=0 or p_currency not in ('SYP','USD')
     or p_note is null or length(btrim(p_note))<3
     or p_idempotency_key is null or length(btrim(p_idempotency_key))<8 then
    raise exception 'Invalid advance details' using errcode='22023';
  end if;
  insert into public.admin_wallet_advances(idempotency_key,user_id,amount,currency,note,created_by)
  values (p_idempotency_key,p_user_id,round(p_amount,2),p_currency,btrim(p_note),v_admin)
  on conflict(idempotency_key) do nothing
  returning * into v_advance;
  if v_advance.id is null then
    select * into v_advance from public.admin_wallet_advances where idempotency_key=p_idempotency_key;
    return jsonb_build_object('ok',true,'duplicate',true,'advance_id',v_advance.id,'user_id',v_advance.user_id,'amount',v_advance.amount,'currency',v_advance.currency);
  end if;
  insert into public.wallets(user_id,balance_usd,balance_syp)
  values(p_user_id,0,0) on conflict(user_id) do nothing;
  if p_currency='SYP' then
    update public.wallets set balance_syp=balance_syp+round(p_amount,2) where user_id=p_user_id returning balance_syp into v_balance;
  else
    update public.wallets set balance_usd=balance_usd+round(p_amount,2) where user_id=p_user_id returning balance_usd into v_balance;
  end if;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values(p_user_id,round(p_amount,2),p_currency,'deposit',btrim(p_note))
  returning * into v_tx;
  insert into public.admin_finance_entries(entry_type,title,amount,cost_amount,currency,created_by,actor_type)
  values('deposit',left(btrim(p_note),160),round(p_amount,2),0,p_currency,v_admin,'admin')
  returning * into v_fin;
  update public.admin_wallet_advances set wallet_transaction_id=v_tx.id,finance_entry_id=v_fin.id where id=v_advance.id;
  return jsonb_build_object('ok',true,'duplicate',false,'advance_id',v_advance.id,'wallet_transaction_id',v_tx.id,'finance_entry_id',v_fin.id,'user_id',p_user_id,'amount',round(p_amount,2),'currency',p_currency,'new_balance',v_balance,'status','advance_pending_receipt');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_admin_wallet_advance_settle(p_advance_id uuid, p_transfer_reference text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_admin constant uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid; v_row public.admin_wallet_advances%rowtype;
begin
 if not exists(select 1 from public.admin_users where user_id=v_admin) then raise exception 'Admin authorization missing' using errcode='42501'; end if;
 if p_transfer_reference is null or p_transfer_reference !~ '^[0-9]{1,30}$' then raise exception 'رقم حوالة شام كاش غير صالح'; end if;
 update public.admin_wallet_advances set transfer_reference=p_transfer_reference, settled_at=now()
 where id=p_advance_id and settled_at is null returning * into v_row;
 if v_row.id is null then
   select * into v_row from public.admin_wallet_advances where id=p_advance_id;
   if v_row.id is null then raise exception 'Advance not found'; end if;
   if v_row.transfer_reference=p_transfer_reference then return jsonb_build_object('ok',true,'duplicate',true,'advance_id',v_row.id,'status','settled'); end if;
   raise exception 'Advance already settled with another reference';
 end if;
 return jsonb_build_object('ok',true,'duplicate',false,'advance_id',v_row.id,'transfer_reference',v_row.transfer_reference,'settled_at',v_row.settled_at,'status','settled');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_allocate_baro_wallet_charge_to_treasury()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin_id uuid;
begin
  if new.transaction_type <> 'baro_manual_wallet_charge'
     or new.baro_manual_order_id is null
     or new.amount >= 0
     or new.currency not in ('USD','SYP') then
    return new;
  end if;

  select au.user_id
    into v_admin_id
  from public.admin_users au
  order by au.created_at asc
  limit 1;

  if v_admin_id is null then
    raise exception 'تعذر تحديد حساب الإدارة لتسجيل تخصيص محفظة BARO.';
  end if;

  insert into public.admin_treasury_entries
    (entry_type,title,amount,currency,reference,notes,created_by)
  values
    ('transfer_out',
     'تخصيص رصيد محفظة إلى BARO اليدوي',
     round(abs(new.amount),2),
     new.currency,
     'baro-wallet-allocation:' || new.id::text,
     'تحويل تخصيص داخلي من مالية BARAN العامة إلى دفتر BARO مقابل طلب BARO مدفوع من محفظة الزبون. ليس مصروفاً خارجياً ولا مبيعاً جديداً في BARAN. طلب BARO: ' || new.baro_manual_order_id::text,
     v_admin_id)
  on conflict (reference)
    where reference like 'baro-wallet-allocation:%'
  do nothing;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_assign_ticket_code()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.feedback_type = 'support' and new.ticket_code is null then
    new.ticket_code := 'BG-' || to_char(coalesce(new.created_at, now()) at time zone 'UTC','YYYYMMDD') || '-' ||
      upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_auto_support_check_secret(p_token text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    p_token is not null
    and length(p_token) >= 32
    and exists (
      select 1 from private.baran_auto_support_secret s
      where s.id = true and s.token = p_token
    ), false
  );
$function$;
CREATE OR REPLACE FUNCTION public.baran_auto_support_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.feedback_type = 'support' then
    insert into public.baran_auto_support_queue(feedback_id, ticket_code, state)
    values (new.id, new.ticket_code, 'queued')
    on conflict (feedback_id) do nothing;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_auto_support_is_enabled()
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select enabled from private.baran_auto_support_settings where id = true), false);
$function$;
CREATE OR REPLACE FUNCTION public.baran_auto_support_requeue_on_message_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.feedback_type = 'support' and new.message is distinct from old.message then
    insert into public.baran_auto_support_queue(feedback_id, ticket_code, state, reason, generated_reply, attempts, last_error, processed_at, updated_at)
    values (new.id, new.ticket_code, 'queued', 'رسالة متابعة جديدة تحتاج إعادة تصنيف آمن', null, 0, null, null, now())
    on conflict (feedback_id) do update
      set ticket_code = excluded.ticket_code,
          state = 'queued',
          reason = excluded.reason,
          generated_reply = null,
          attempts = 0,
          last_error = null,
          processed_at = null,
          updated_at = now();
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_award_order_loyalty_points()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_category text; v_f public.order_fulfillment%rowtype; v_sale_usd numeric(18,4);
 v_cost_usd numeric(18,4); v_profit_usd numeric(18,4); v_lifetime bigint:=0;
 v_multiplier numeric(6,3):=1.000; v_points bigint; v_tx_id uuid;
begin
 if new.status<>'completed' or old.status='completed' then return new; end if;
 select p.category into v_category from public.products p where p.product_code=new.product_code;
 if v_category is null or v_category not in ('game','ai','vpn','app') then return new; end if;
 select * into v_f from public.order_fulfillment f where f.order_id=new.id for update;
 if not found or v_f.supplier_status<>'completed' or v_f.dispatch_state<>'succeeded'
   or v_f.supplier_total_cost is null or v_f.supplier_cost_currency not in ('USD','SYP') then return new; end if;
 if v_f.supplier_cost_currency='USD' then v_cost_usd:=round(v_f.supplier_total_cost,4);
 else
   if coalesce(v_f.supplier_cost_exchange_rate,0)<=0 then return new; end if;
   v_cost_usd:=round(v_f.supplier_total_cost/v_f.supplier_cost_exchange_rate,4);
 end if;
 v_sale_usd:=round(coalesce(new.total_price_usd,0),4);
 v_profit_usd:=round(v_sale_usd-v_cost_usd,4);
 if v_sale_usd<=0 or v_profit_usd<=0 then return new; end if;
 select coalesce(cl.lifetime_earned,0) into v_lifetime from public.customer_loyalty cl where cl.user_id=new.user_id;
 v_multiplier:=case when coalesce(v_lifetime,0)>=15000 then 2.000
   when coalesce(v_lifetime,0)>=5000 then 1.500 when coalesce(v_lifetime,0)>=1000 then 1.250 else 1.000 end;
 -- 1,000 points = $1; base 10 points per eligible USD; Bronze cap 5% of realized gross profit; VIP multipliers raise the cap up to 10% for Platinum.
 v_points:=floor(least(floor(v_sale_usd*10),floor(v_profit_usd*50))*v_multiplier)::bigint;
 if v_points<1 then return new; end if;
 insert into public.loyalty_transactions(user_id,points,transaction_type,description,order_id)
 values(new.user_id,v_points,'earn','مكافأة BARAN CLUB عن الطلب المكتمل #'||left(new.id::text,8),new.id)
 on conflict(order_id) where order_id is not null and transaction_type='earn' do nothing returning id into v_tx_id;
 if v_tx_id is not null then
  insert into public.customer_loyalty(user_id,points_balance,lifetime_earned,updated_at)
  values(new.user_id,v_points,v_points,now())
  on conflict(user_id) do update set points_balance=public.customer_loyalty.points_balance+excluded.points_balance,
   lifetime_earned=public.customer_loyalty.lifetime_earned+excluded.lifetime_earned,updated_at=now();
 end if;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_claim_push_delivery(p_notification_id uuid, p_subscription_id uuid, p_max_attempts integer DEFAULT 3)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  claimed boolean := false;
  jwt_role text;
begin
  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  );

  if jwt_role is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  insert into public.baran_push_delivery_logs (
    notification_id, subscription_id, status, attempt_count, updated_at
  ) values (
    p_notification_id, p_subscription_id, 'processing', 1, now()
  )
  on conflict (notification_id, subscription_id) do update
    set status = 'processing',
        attempt_count = public.baran_push_delivery_logs.attempt_count + 1,
        http_status = null,
        error_code = null,
        last_error = null,
        updated_at = now()
    where public.baran_push_delivery_logs.status not in ('sent','expired')
      and public.baran_push_delivery_logs.attempt_count < greatest(1, least(p_max_attempts, 5))
      and (
        public.baran_push_delivery_logs.status <> 'processing'
        or public.baran_push_delivery_logs.updated_at < now() - interval '2 minutes'
      )
  returning true into claimed;

  return coalesce(claimed, false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_club_keep_first_activation_immutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if old.activated_at is not null and (
    new.activated_at is distinct from old.activated_at
    or new.activated_by is distinct from old.activated_by
  ) then
    raise exception 'club_activation_is_immutable' using errcode = '22023';
  end if;
  if new.activated_at is not null and new.activated_by is null then
    raise exception 'club_activation_actor_required' using errcode = '22023';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product.id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  SELECT nullif(c.product_data->>'price','')::numeric
    INTO v_cost
    FROM public.baran_homscard_catalog_cache c
   WHERE c.product_id=v_mapping.supplier_sku
     AND c.is_present IS TRUE
     AND c.last_seen_at IS NOT NULL
     AND c.last_seen_at >= now()-interval '60 minutes'
     AND coalesce((c.product_data->>'available')::boolean,false) IS TRUE
   ORDER BY c.last_seen_at DESC
   LIMIT 1;
  IF v_cost IS NULL OR v_cost<=0 OR abs(v_cost-v_mapping.unit_cost)>0.000001 THEN
    RAISE EXCEPTION 'تكلفة الربط لا تطابق آخر سعر في كتالوج المورد' USING errcode='55000';
  END IF;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         CASE WHEN v_product.category='telecom' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_mapping.unit_cost*(1+v_markup/100),8)
    ELSE round(v_mapping.unit_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001 < (CASE WHEN v_product.category='telecom' THEN ceil(v_expected_sale*150) ELSE round(v_expected_sale*v_rate,2) END) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND abs(v_markup-2)>0.000001 THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  SELECT * INTO v_config FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id FOR UPDATE;
  IF NOT FOUND OR NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_create_homscard_selected_order(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text, p_request_id uuid, p_verified_supplier_unit_cost numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_product public.products%rowtype;
  v_supplier_id uuid;
  v_mapping public.supplier_products%rowtype;
  v_audit record;
  v_config private.baran_supplier_api_configs%rowtype;
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_params jsonb;
  v_input jsonb;
  v_product_type text;
  v_min integer;
  v_max integer;
  v_cost numeric;
  v_markup numeric;
  v_rate numeric;
  v_expected_sale numeric;
  v_sale_unit numeric;
  v_amount numeric;
  v_balance numeric;
  v_prepare jsonb;
  v_attempt_id uuid;
  v_supplier_uuid uuid;
  v_supplier_sku text;
  v_transaction_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL
     OR p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9_]{3,100}$'
     OR p_quantity IS NULL OR p_quantity<1 OR p_quantity>100000000
     OR p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP')
     OR v_player IS NULL OR length(v_player)<2 OR length(v_player)>100 THEN
    RAISE EXCEPTION 'بيانات الطلب غير صالحة' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||p_request_id::text,0));

  SELECT * INTO v_existing
    FROM public.orders
   WHERE user_id=p_user_id AND client_request_id=p_request_id
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.product_code<>p_product_code OR v_existing.quantity<>p_quantity
       OR v_existing.payment_currency<>p_payment_currency
       OR coalesce(v_existing.player_id,'')<>v_player THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    SELECT a.id,a.supplier_order_uuid,sp.supplier_sku
      INTO v_attempt_id,v_supplier_uuid,v_supplier_sku
      FROM private.baran_supplier_order_attempts a
      JOIN public.order_fulfillment f ON f.order_id=a.order_id
      JOIN public.supplier_products sp ON sp.product_id=(
        SELECT p.id FROM public.products p WHERE p.product_code=v_existing.product_code
      ) AND sp.supplier_id=f.supplier_id AND sp.is_preferred=true
     WHERE a.order_id=v_existing.id
     ORDER BY a.attempt_number DESC LIMIT 1;
    IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL OR v_supplier_sku IS NULL THEN
      RAISE EXCEPTION 'محاولة المورد السابقة غير مكتملة؛ أوقفنا التكرار للمراجعة' USING errcode='55000';
    END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'supplier_order_uuid',v_supplier_uuid,
      'supplier_sku',v_supplier_sku,'quantity',v_existing.quantity);
  END IF;

  SELECT * INTO v_product
    FROM public.products p
   WHERE p.product_code=p_product_code
     AND p.is_active=true
     AND p.catalog_visible=true
     AND p.category IN ('game','app','ai','vpn','gift_card','subscription','wallet','telecom')
     AND p.catalog_group IN ('homscard_fixed','homscard_variable')
     AND p.price_usd>0 AND p.price_syp>0
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير معتمد أو غير ظاهر للبيع حالياً' USING errcode='55000';
  END IF;

  SELECT s.id INTO v_supplier_id
    FROM public.suppliers s
   WHERE lower(s.name)='homscard' AND s.is_active=true
   LIMIT 1;
  IF v_supplier_id IS NULL THEN
    RAISE EXCEPTION 'مورد HomsCard غير مفعّل' USING errcode='55000';
  END IF;

  SELECT * INTO v_mapping
    FROM public.supplier_products sp
   WHERE sp.supplier_id=v_supplier_id AND sp.product_id=v_product.id
     AND sp.is_preferred=true AND sp.currency='USD' AND sp.unit_cost>0
   FOR SHARE;
  IF NOT FOUND OR v_mapping.supplier_sku !~ '^[0-9]{1,10}$' THEN
    RAISE EXCEPTION 'ربط المورد أو رمز SKU غير صالح' USING errcode='55000';
  END IF;

  IF NOT public.baran_homscard_selected_purchase_allows(v_mapping.supplier_sku) THEN
    RAISE EXCEPTION 'الشراء متوقف: يلزم فتح مفاتيح المتجر والمورد والمنتج المحدد' USING errcode='42501';
  END IF;

  SELECT ai.product_id,ai.product_name,ai.product_data,ai.page_data,ai.updated_at
    INTO v_audit
    FROM public.baran_homscard_audit_items ai
   WHERE ai.product_id=v_mapping.supplier_sku AND ai.page_status='success'
   ORDER BY ai.updated_at DESC LIMIT 1;
  IF NOT FOUND
     OR coalesce((v_audit.product_data->>'available')::boolean,false) IS NOT TRUE
     OR coalesce(v_audit.page_data->>'text','') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'فحص المورد قديم أو المنتج غير متاح أو لا يثبت حقل Player ID' USING errcode='55000';
  END IF;

  v_product_type:=lower(coalesce(v_audit.product_data->>'product_type',''));
  v_params:=CASE WHEN jsonb_typeof(v_audit.product_data->'params')='array'
    THEN v_audit.product_data->'params' ELSE '[]'::jsonb END;
  IF jsonb_array_length(v_params)<>1 OR coalesce(v_params->>0,'') !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال' ELSE 'player\s*id' END) THEN
    RAISE EXCEPTION 'هذا المنتج لا يطابق حالياً عقد الشحن المدعوم (حقل Player ID واحد فقط)' USING errcode='55000';
  END IF;

  IF v_product_type='package' THEN
    IF p_quantity<>1 OR v_product.catalog_group<>'homscard_fixed' THEN
      RAISE EXCEPTION 'هذه باقة ثابتة والكمية الصحيحة لها 1' USING errcode='22023';
    END IF;
  ELSIF v_product_type='quantity' THEN
    IF v_product.catalog_group<>'homscard_variable' THEN
      RAISE EXCEPTION 'تصنيف نوع المنتج لا يطابق إعداد الشراء' USING errcode='55000';
    END IF;
    v_min:=nullif(v_audit.product_data#>>'{qty_values,min}','')::integer;
    v_max:=nullif(v_audit.product_data#>>'{qty_values,max}','')::integer;
    IF v_min IS NULL OR v_max IS NULL OR v_min<1 OR v_max<v_min
       OR p_quantity<v_min OR p_quantity>v_max THEN
      RAISE EXCEPTION 'الكمية خارج حدود المورد المحددة' USING errcode='22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'نوع المنتج لدى المورد غير مدعوم للشراء الآلي' USING errcode='55000';
  END IF;

  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'سعر HomsCard المباشر غير صالح' USING errcode='22023';
  END IF;
  v_cost:=p_verified_supplier_unit_cost;

  v_input:=v_mapping.input_schema;
  IF v_input IS NULL OR jsonb_typeof(v_input)<>'array' OR jsonb_array_length(v_input)<>1
     OR (coalesce(v_input->0->>'label','')||' '||coalesce(v_input->0->>'name','')) !~* (CASE WHEN v_product.category='telecom' THEN 'player\s*id|معرف اللاعب|ايدي اللاعب|phone|mobile|telephone|رقم\s*الهاتف|رقم\s*الموبايل|رقم\s*الجوال|معرف الهاتف' ELSE 'player\s*id|معرف اللاعب|ايدي اللاعب' END)
     OR coalesce((v_input->0->>'required')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'حقل Player ID في ربط المورد غير معتمد أو غير إلزامي' USING errcode='55000';
  END IF;

  SELECT coalesce(v_product.markup_percent,CASE WHEN v_product.category='telecom' THEN 2 ELSE ss.product_markup_percent END),
         CASE WHEN v_product.category='telecom' THEN 1.5 ELSE ss.market_exchange_rate*(1+ss.fx_buffer_percent/100)/100 END
    INTO v_markup,v_rate
    FROM public.store_settings ss WHERE ss.id='main';
  IF v_markup IS NULL OR v_markup<0 OR v_rate IS NULL OR v_rate<=0 THEN
    RAISE EXCEPTION 'إعدادات التسعير غير صالحة' USING errcode='22023';
  END IF;
  v_expected_sale:=CASE WHEN v_product_type='quantity' OR v_product.category='telecom'
    THEN round(v_cost*(1+v_markup/100),8)
    ELSE round(v_cost*(1+v_markup/100),2) END;
  IF v_product.price_usd+0.00000001<v_expected_sale
     OR v_product.price_syp+0.001 < (CASE WHEN v_product.category='telecom' THEN ceil(v_expected_sale*150) ELSE round(v_expected_sale*v_rate,2) END) THEN
    RAISE EXCEPTION 'سعر البيع أقل من تكلفة المورد والهامش واحتياط الصرف؛ أوقفنا الطلب قبل الخصم' USING errcode='55000';
  END IF;
  IF v_product.category='telecom' AND abs(v_markup-2)>0.000001 THEN
    RAISE EXCEPTION 'منتجات الاتصالات يجب أن تبقى على هامش 2%% محسوب بدقة قبل الشراء' USING errcode='55000';
  END IF;
  v_sale_unit:=greatest(v_product.price_usd,v_expected_sale);

  SELECT * INTO v_config FROM private.baran_supplier_api_configs c
   WHERE c.supplier_id=v_supplier_id FOR UPDATE;
  IF NOT FOUND OR NOT v_config.integration_enabled OR NOT v_config.execution_enabled
     OR v_config.connection_status<>'ready'
     OR v_config.create_order_path<>'/order.php'
     OR v_config.order_status_path<>'/check.php'
     OR v_config.auth_secret_name IS NULL THEN
    RAISE EXCEPTION 'تنفيذ HomsCard غير مفعّل أو غير جاهز؛ لم يتم إنشاء طلب أو خصم رصيد' USING errcode='55000';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(p_user_id,0,0) ON CONFLICT(user_id) DO NOTHING;

  INSERT INTO public.orders(
    user_id,product_code,player_id,quantity,payment_currency,client_request_id
  ) VALUES(p_user_id,p_product_code,v_player,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount:=CASE WHEN p_payment_currency='USD' THEN v_order.total_price_usd ELSE v_order.total_price_syp END;
  SELECT CASE WHEN p_payment_currency='USD' THEN w.balance_usd ELSE w.balance_syp END
    INTO v_balance FROM public.wallets w WHERE w.user_id=p_user_id FOR UPDATE;
  IF v_amount IS NULL OR v_amount<=0 OR v_balance IS NULL OR v_balance<v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب';
  END IF;

  UPDATE public.wallets SET
    balance_usd=CASE WHEN p_payment_currency='USD' THEN balance_usd-v_amount ELSE balance_usd END,
    balance_syp=CASE WHEN p_payment_currency='SYP' THEN balance_syp-v_amount ELSE balance_syp END
   WHERE user_id=p_user_id;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(p_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع منتج HomsCard محدد #'||left(v_order.id::text,8),v_order.id)
  RETURNING id INTO v_transaction_id;

  INSERT INTO public.order_fulfillment(order_id,supplier_status,dispatch_state)
  VALUES(v_order.id,'not_sent','not_queued') ON CONFLICT(order_id) DO NOTHING;

  v_prepare:=public.baran_supplier_prepare_order(v_order.id,p_verified_supplier_unit_cost);
  IF nullif(v_prepare->>'supplier_id','')::uuid IS DISTINCT FROM v_supplier_id THEN
    RAISE EXCEPTION 'اختيار المورد داخل مسار التجهيز لا يطابق HomsCard؛ ألغينا الطلب والخصم';
  END IF;
  IF coalesce((v_prepare->>'queued')::boolean,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'تعذر تجهيز الطلب لدى HomsCard: %',coalesce(v_prepare->>'message','unknown');
  END IF;

  v_attempt_id:=nullif(v_prepare->>'attempt_id','')::uuid;
  SELECT a.supplier_order_uuid INTO v_supplier_uuid
    FROM private.baran_supplier_order_attempts a WHERE a.id=v_attempt_id;
  IF v_attempt_id IS NULL OR v_supplier_uuid IS NULL THEN
    RAISE EXCEPTION 'تعذر إنشاء محاولة مورد أو UUID صالح؛ ألغينا الطلب والخصم' USING errcode='55000';
  END IF;

  UPDATE public.order_fulfillment SET supplier_order_uuid=v_supplier_uuid,updated_at=now()
   WHERE order_id=v_order.id;

  RETURN jsonb_build_object('success',true,'duplicate',false,'order_id',v_order.id,
    'status','awaiting_supplier','amount_charged',v_amount,'payment_currency',p_payment_currency,
    'supplier_order_uuid',v_supplier_uuid,'supplier_sku',v_mapping.supplier_sku,
    'attempt_id',v_attempt_id,'quantity',p_quantity,'product_name',v_product.name,
    'wallet_transaction_id',v_transaction_id);
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_create_wallet_order(p_product_code text, p_quantity integer, p_player_id text, p_payment_currency text, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_balance numeric;
  v_amount numeric;
  v_player_id text := nullif(btrim(coalesce(p_player_id,'')),'');
  v_product_category text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول أولاً.' USING errcode='28000';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'معرّف الطلب غير صالح.' USING errcode='22023';
  END IF;

  IF p_product_code IS NULL OR p_product_code !~ '^[A-Z0-9][A-Z0-9_-]{1,59}$' THEN
    RAISE EXCEPTION 'رمز المنتج غير صالح.' USING errcode='22023';
  END IF;

  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100 THEN
    RAISE EXCEPTION 'الكمية يجب أن تكون بين 1 و100.' USING errcode='22023';
  END IF;

  IF p_payment_currency IS NULL OR p_payment_currency NOT IN ('USD','SYP') THEN
    RAISE EXCEPTION 'عملة الدفع غير مدعومة.' USING errcode='22023';
  END IF;

  IF v_player_id IS NOT NULL AND char_length(v_player_id) > 100 THEN
    RAISE EXCEPTION 'معرّف اللاعب طويل جداً.' USING errcode='22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text || ':' || p_request_id::text,0));

  SELECT * INTO v_existing
  FROM public.orders
  WHERE user_id=v_user_id AND client_request_id=p_request_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.product_code<>p_product_code
       OR v_existing.quantity<>p_quantity
       OR coalesce(v_existing.player_id,'')<>coalesce(v_player_id,'')
       OR v_existing.payment_currency<>p_payment_currency THEN
      RAISE EXCEPTION 'معرّف الطلب مستخدم لطلب مختلف.' USING errcode='22023';
    END IF;
    RETURN jsonb_build_object(
      'success',true,'duplicate',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_currency',v_existing.payment_currency,
      'total_usd',v_existing.total_price_usd,'total_syp',v_existing.total_price_syp
    );
  END IF;

  SELECT category INTO v_product_category
  FROM public.products
  WHERE product_code=p_product_code AND is_active=true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير متاح حالياً.' USING errcode='P0002';
  END IF;

  -- Never charge a customer unless this product has an active, explicitly execution-enabled supplier integration.
  IF NOT EXISTS (
    SELECT 1
    FROM public.products p
    JOIN public.supplier_products sp ON sp.product_id = p.id
    JOIN public.suppliers s ON s.id = sp.supplier_id AND s.is_active = true
    JOIN private.baran_supplier_api_configs c ON c.supplier_id = s.id
    WHERE p.product_code = p_product_code
      AND p.is_active = true
      AND c.integration_enabled = true
      AND c.execution_enabled = true
      AND c.api_base_url IS NOT NULL
      AND c.auth_secret_name IS NOT NULL
      AND c.create_order_path IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'الشراء غير متاح حالياً: لم يتم اعتماد مورد وتنشيط تنفيذ API لهذا المنتج.' USING errcode='55000';
  END IF;

  IF v_product_category='game' AND (v_player_id IS NULL OR char_length(v_player_id)<3) THEN
    RAISE EXCEPTION 'أدخل معرّف اللاعب بشكل صحيح.' USING errcode='22023';
  END IF;

  IF (left(p_product_code,5)='PUBG_' OR left(p_product_code,9)='FREEFIRE_')
     AND (v_player_id IS NULL OR v_player_id !~ '^[0-9]{5,24}$') THEN
    RAISE EXCEPTION 'أدخل Player ID رقمياً صحيحاً من 5 إلى 24 رقماً.' USING errcode='22023';
  END IF;

  INSERT INTO public.wallets(user_id,balance_usd,balance_syp)
  VALUES(v_user_id,0,0)
  ON CONFLICT(user_id) DO NOTHING;

  SELECT * INTO v_order
  FROM public.orders
  WHERE false;

  INSERT INTO public.orders(user_id,product_code,player_id,quantity,payment_currency,client_request_id)
  VALUES(v_user_id,p_product_code,v_player_id,p_quantity,p_payment_currency,p_request_id)
  RETURNING * INTO v_order;

  v_amount := CASE WHEN p_payment_currency='USD'
    THEN v_order.total_price_usd ELSE v_order.total_price_syp END;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'تعذر احتساب سعر الطلب.' USING errcode='22023';
  END IF;

  SELECT CASE WHEN p_payment_currency='USD' THEN balance_usd ELSE balance_syp END
  INTO v_balance
  FROM public.wallets
  WHERE user_id=v_user_id
  FOR UPDATE;

  IF v_balance IS NULL OR v_balance < v_amount THEN
    RAISE EXCEPTION 'رصيد محفظتك غير كافٍ لإتمام الطلب.';
  END IF;

  IF p_payment_currency='USD' THEN
    UPDATE public.wallets SET balance_usd=balance_usd-v_amount WHERE user_id=v_user_id;
  ELSE
    UPDATE public.wallets SET balance_syp=balance_syp-v_amount WHERE user_id=v_user_id;
  END IF;

  INSERT INTO public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  VALUES(v_user_id,v_amount,p_payment_currency,'order_payment',
    'دفع طلب Baran Game #'||left(v_order.id::text,8),v_order.id);

  INSERT INTO public.order_fulfillment(order_id,supplier_status)
  VALUES(v_order.id,'not_sent')
  ON CONFLICT(order_id) DO NOTHING;

  RETURN jsonb_build_object(
    'success',true,'duplicate',false,'order_id',v_order.id,
    'status',v_order.status,'payment_currency',p_payment_currency,
    'amount_charged',v_amount,'total_usd',v_order.total_price_usd,
    'total_syp',v_order.total_price_syp
  );
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_emit_notifications()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  admin_row record;
  status_label text;
  target_body text;
begin
  if tg_table_name = 'deposit_requests' then
    if tg_op = 'INSERT' then
      for admin_row in select user_id from public.admin_users loop
        insert into public.baran_notifications
          (recipient_id,audience,kind,title,body,entity_type,entity_id)
        values
          (admin_row.user_id,'admin','deposit_new','طلب إيداع جديد',
           'وصل طلب إيداع جديد بقيمة ' || new.amount::text || ' ' || new.currency || '، بانتظار مراجعتك.',
           'deposit',new.id);
      end loop;
    elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
      status_label := case new.status when 'approved' then 'تمت الموافقة' when 'rejected' then 'تم الرفض' else 'قيد المراجعة' end;
      insert into public.baran_notifications
        (recipient_id,audience,kind,title,body,entity_type,entity_id)
      values
        (new.user_id,'customer','deposit_status','تحديث طلب الإيداع',
         'حالة طلب الإيداع ' || status_label || '.', 'deposit',new.id);
    end if;
    return new;
  end if;

  if tg_table_name = 'customer_feedback' then
    if tg_op = 'INSERT' and new.feedback_type = 'support' then
      for admin_row in select user_id from public.admin_users loop
        insert into public.baran_notifications
          (recipient_id,audience,kind,title,body,entity_type,entity_id)
        values
          (admin_row.user_id,'admin','support_new','تذكرة دعم جديدة',
           'وصلت تذكرة ' || coalesce(new.ticket_code,'دعم جديد') || ': ' || coalesce(new.subject,'طلب دعم جديد'),
           'ticket',new.id);
      end loop;
    elsif tg_op = 'UPDATE' and new.feedback_type = 'support'
      and (old.status is distinct from new.status or old.admin_reply is distinct from new.admin_reply) then
      status_label := case new.status when 'in_progress' then 'قيد المعالجة' when 'completed' then 'تم الحل / الإغلاق' when 'rejected' then 'مرفوضة' else 'جديدة' end;
      target_body := 'تم تحديث تذكرتك ' || coalesce(new.ticket_code,'') || '، الحالة: ' || status_label || '.';
      if new.admin_reply is not null and new.admin_reply is distinct from old.admin_reply then
        target_body := target_body || ' يوجد رد جديد من الإدارة.';
      end if;
      insert into public.baran_notifications
        (recipient_id,audience,kind,title,body,entity_type,entity_id)
      values
        (new.user_id,'customer','support_update','تحديث تذكرة الدعم',target_body,'ticket',new.id);
    end if;
    return new;
  end if;

  if tg_table_name = 'orders' then
    if tg_op = 'INSERT' then
      for admin_row in select user_id from public.admin_users loop
        insert into public.baran_notifications
          (recipient_id,audience,kind,title,body,entity_type,entity_id)
        values
          (admin_row.user_id,'admin','order_new','طلب جديد في المتجر',
           'وصل طلب جديد للمنتج ' || new.product_code || '، الكمية: ' || new.quantity::text || '.',
           'order',new.id);
      end loop;
    elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
      status_label := case new.status
        when 'completed' then 'مكتمل' when 'fulfilled' then 'تم التنفيذ'
        when 'delivered' then 'تم التسليم' when 'cancelled' then 'ملغي'
        when 'failed' then 'تعذر التنفيذ' else new.status end;
      insert into public.baran_notifications
        (recipient_id,audience,kind,title,body,entity_type,entity_id)
      values
        (new.user_id,'customer','order_status','تحديث حالة الطلب',
         'تم تحديث حالة طلبك ' || new.product_code || ' إلى: ' || status_label || '.',
         'order',new.id);
    end if;
  end if;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_find_transfer_recipient(p_email text)
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); normalized_email text:=lower(btrim(coalesce(p_email,'')));
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if not public.baran_wallet_transfer_owner() then raise exception 'هذه الميزة مخصصة لصاحب المتجر فقط.' using errcode='42501'; end if;
 if length(normalized_email)<6 or length(normalized_email)>254 or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
  raise exception 'أدخل البريد الإلكتروني الصحيح للمستلم.';
 end if;
 return query select u.id,coalesce(nullif(btrim(p.full_name),''),split_part(u.email,'@',1))
 from auth.users u left join public.profiles p on p.id=u.id
 where lower(u.email)=normalized_email and u.id<>actor and u.deleted_at is null limit 1;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_get_homscard_reconcile_attempt(p_order_id uuid)
 RETURNS TABLE(attempt_id uuid, attempt_number integer, supplier_order_uuid uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_order_id is null then
    raise exception 'Order id is required' using errcode='22023';
  end if;

  return query
  select a.id, a.attempt_number, a.supplier_order_uuid
  from private.baran_supplier_order_attempts a
  join public.suppliers s on s.id = a.supplier_id
  where a.order_id = p_order_id
    and lower(s.name) = 'homscard'
  order by a.attempt_number desc, a.created_at desc
  limit 1;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_get_shamcash_control()
 RETURNS TABLE(integration_enabled boolean, auto_credit_enabled boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  select c.integration_enabled, c.auto_credit_enabled
  from private.baran_payment_provider_controls as c
  where c.provider_key = 'sham_cash'
  limit 1;
$function$;
CREATE OR REPLACE FUNCTION public.baran_homscard_admin_monitor_snapshot()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_supplier_id uuid;
  v_config jsonb;
  v_snapshots jsonb;
  v_events jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;

  select s.id into v_supplier_id
  from public.suppliers s
  where s.name = 'HomsCard'
  limit 1;

  if v_supplier_id is null then
    return jsonb_build_object('success', false, 'error', 'supplier_not_found');
  end if;

  select jsonb_build_object(
    'integration_enabled', c.integration_enabled,
    'execution_enabled', c.execution_enabled,
    'connection_status', c.connection_status,
    'low_balance_threshold', c.low_balance_threshold,
    'last_balance', c.last_balance,
    'balance_currency', c.balance_currency,
    'last_balance_check_at', c.last_balance_check_at,
    'last_health_check_at', c.last_health_check_at,
    'last_error', c.last_error
  ) into v_config
  from private.baran_supplier_api_configs c
  where c.supplier_id = v_supplier_id;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.checked_at desc), '[]'::jsonb)
    into v_snapshots
  from (
    select b.checked_at, b.balance, b.currency, b.threshold, b.status
    from private.baran_supplier_balance_snapshots b
    where b.supplier_id = v_supplier_id
    order by b.checked_at desc
    limit 10
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_events
  from (
    select e.event_type, e.severity, e.message, e.details, e.created_at
    from private.baran_supplier_events e
    where e.supplier_id = v_supplier_id
      and e.event_type in ('health_check', 'balance_check')
    order by e.created_at desc
    limit 30
  ) x;

  return jsonb_build_object(
    'success', true,
    'config', coalesce(v_config, '{}'::jsonb),
    'snapshots', v_snapshots,
    'events', v_events,
    'fetched_at', now()
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_homscard_balance_poll_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config record;
  v_token text;
  v_now timestamptz := clock_timestamp();
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  select c.supplier_id,c.api_base_url,c.balance_path,c.auth_secret_name,
         c.auth_header_name,c.auth_prefix,c.balance_currency,
         c.integration_enabled,c.balance_poll_enabled,
         c.balance_poll_retry_after_until,c.balance_poll_last_attempt_at,
         c.balance_poll_lease_expires_at,s.is_active as supplier_active
    into v_config
  from private.baran_supplier_api_configs c
  join public.suppliers s on s.id=c.supplier_id
  where c.adapter_key='homscard'
  order by c.created_at desc
  limit 1
  for update of c;

  if not found then
    return jsonb_build_object('success',false,'error','supplier_config_missing');
  end if;

  if v_config.balance_poll_enabled is not true then
    return jsonb_build_object('success',true,'claimed',false,'reason','poll_disabled');
  end if;
  if v_config.integration_enabled is not true or v_config.supplier_active is not true then
    return jsonb_build_object(
      'success',true,'claimed',false,
      'reason',case when v_config.integration_enabled is not true
        then 'supplier_integration_disabled' else 'supplier_inactive' end
    );
  end if;
  if v_config.balance_poll_retry_after_until is not null
     and v_config.balance_poll_retry_after_until>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','supplier_retry_after','retry_at',v_config.balance_poll_retry_after_until);
  end if;
  if v_config.balance_poll_lease_expires_at is not null
     and v_config.balance_poll_lease_expires_at>v_now then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_lease_active','retry_at',v_config.balance_poll_lease_expires_at);
  end if;
  if v_config.balance_poll_last_attempt_at is not null
     and v_config.balance_poll_last_attempt_at>v_now-interval '4 minutes 30 seconds' then
    return jsonb_build_object('success',true,'claimed',false,
      'reason','poll_throttled','retry_at',v_config.balance_poll_last_attempt_at+interval '4 minutes 30 seconds');
  end if;

  v_token := encode(extensions.gen_random_bytes(32),'hex');
  update private.baran_supplier_api_configs
     set balance_poll_last_attempt_at=v_now,
         balance_poll_lease_expires_at=v_now+interval '4 minutes 30 seconds',
         balance_poll_claim_token=v_token,
         updated_at=now()
   where supplier_id=v_config.supplier_id;

  return jsonb_build_object(
    'success',true,'claimed',true,
    'supplier_id',v_config.supplier_id,
    'claim_token',v_token,
    'api_base_url',v_config.api_base_url,
    'balance_path',v_config.balance_path,
    'auth_secret_name',v_config.auth_secret_name,
    'auth_header_name',v_config.auth_header_name,
    'auth_prefix',v_config.auth_prefix,
    'balance_currency',v_config.balance_currency
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_homscard_purchase_control_status(p_product_skus text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_product_skus is null or cardinality(p_product_skus) > 100 then
    raise exception 'A list of at most 100 product SKUs is required' using errcode='22023';
  end if;
  if exists (
    select 1 from unnest(p_product_skus) as sku
    where sku is null or sku !~ '^[0-9]{1,10}$'
  ) then
    raise exception 'Invalid HomsCard product SKU' using errcode='22023';
  end if;

  select coalesce(jsonb_object_agg(x.sku, jsonb_build_object(
    'enabled', coalesce(c.enabled, false),
    'purchase_allowed', public.baran_homscard_selected_purchase_allows(x.sku)
  )), '{}'::jsonb)
    into v_result
    from (select distinct unnest(p_product_skus) as sku) x
    left join private.baran_purchase_controls c
      on c.scope='product' and c.scope_key=x.sku;

  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_homscard_selected_purchase_allows(p_product_sku text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    coalesce(bool_and(c.enabled),false)
    AND count(*)=3
    AND EXISTS (
      SELECT 1
      FROM public.suppliers s
      JOIN private.baran_supplier_api_configs cfg ON cfg.supplier_id=s.id
      WHERE lower(s.name)='homscard' AND s.is_active=true
        AND cfg.integration_enabled=true AND cfg.execution_enabled=true
        AND cfg.connection_status='ready'
        AND cfg.create_order_path='/order.php'
        AND cfg.order_status_path='/check.php'
        AND cfg.auth_secret_name IS NOT NULL
    )
  FROM private.baran_purchase_controls c
  WHERE (c.scope='store' AND c.scope_key='checkout')
     OR (c.scope='supplier' AND c.scope_key='homscard')
     OR (c.scope='product' AND c.scope_key=coalesce(p_product_sku,''));
$function$;
CREATE OR REPLACE FUNCTION public.baran_homscard_set_import_admin_state(p_supplier_id uuid, p_supplier_sku text, p_stopped boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.baran_homscard_import_registry%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_supplier_sku !~ '^[0-9]{1,10}$' or p_stopped is null then
    raise exception 'Invalid HomsCard admin state request';
  end if;
  update public.baran_homscard_import_registry
     set admin_stopped=p_stopped,
         admin_enabled=not p_stopped,
         sale_enabled=false,
         updated_at=now()
   where supplier_id=p_supplier_id and supplier_sku=p_supplier_sku
   returning * into v_row;
  if not found then
    raise exception 'HomsCard import SKU not found' using errcode='P0002';
  end if;
  return jsonb_build_object(
    'supplier_sku',v_row.supplier_sku,
    'admin_stopped',v_row.admin_stopped,
    'admin_enabled',v_row.admin_enabled,
    'sale_enabled',v_row.sale_enabled,
    'updated_at',v_row.updated_at
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_import_homscard_catalog(p_supplier_id uuid, p_products jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item jsonb;
  v_sku text;
  v_name text;
  v_category text;
  v_classification_status text;
  v_source_category text;
  v_source_type text;
  v_cost numeric;
  v_available boolean;
  v_product_id uuid;
  v_code text;
  v_inserted integer := 0;
  v_linked integer := 0;
  v_conflicts integer := 0;
  v_registry integer := 0;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_products is null
     or jsonb_typeof(p_products) <> 'array'
     or jsonb_array_length(p_products) > 10000 then
    raise exception 'Invalid HomsCard import batch';
  end if;

  -- Reject the entire batch before writes if the identity contract is malformed.
  if exists (
    select 1 from jsonb_array_elements(p_products) as e(value)
    where coalesce(e.value->>'sku','') !~ '^[0-9]{1,10}$'
  ) then
    raise exception 'HOMSCARD_IMPORT_INVALID_SKU';
  end if;
  if (select count(*) from jsonb_array_elements(p_products)) <>
     (select count(distinct e.value->>'sku') from jsonb_array_elements(p_products) as e(value)) then
    raise exception 'HOMSCARD_IMPORT_DUPLICATE_SKU';
  end if;

  -- Serialize concurrent complete-catalog imports for this supplier.
  perform pg_advisory_xact_lock(hashtextextended(p_supplier_id::text || ':homscard-full-import',0));

  for v_item in select value from jsonb_array_elements(p_products)
  loop
    v_sku := v_item->>'sku';
    v_source_category := left(coalesce(v_item->>'source_category',''),120);
    v_source_type := left(coalesce(v_item->>'source_type',''),80);
    v_name := left(coalesce(nullif(btrim(v_item->>'name'),''),'HomsCard SKU ' || v_sku),120);
    v_cost := case
      when coalesce(v_item->>'unit_cost','') ~ '^[0-9]+(\.[0-9]+)?$'
        then (v_item->>'unit_cost')::numeric
      else 0
    end;
    v_available := case
      when v_item->>'supplier_available'='true' then true
      when v_item->>'supplier_available'='false' then false
      else null
    end;

    v_category := case
      when v_item->>'category' in ('game','ai','vpn','gift_card','app','subscription','wallet','telecom')
        then v_item->>'category'
      else 'game'
    end;
    v_classification_status := case
      when v_item->>'classification_status'='classified' then 'classified'
      else 'unclassified'
    end;

    select sp.product_id into v_product_id
      from public.supplier_products sp
     where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
     limit 1;

    if v_product_id is null then
      v_code := 'HOMSCARD_' || v_sku;
      select p.id into v_product_id from public.products p where p.product_code=v_code;

      if v_product_id is not null and not exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
           and sp.product_id=v_product_id
      ) then
        -- Never attach a supplier SKU to an unrelated legacy product merely
        -- because its local product_code happens to match the generated code.
        v_product_id := null;
        v_code := 'HOMSCARD_' || v_sku || '_' || upper(substr(md5(p_supplier_id::text),1,8));
        select p.id into v_product_id from public.products p where p.product_code=v_code;
        if v_product_id is not null then
          raise exception 'HOMSCARD_IMPORT_DETERMINISTIC_CODE_COLLISION for SKU %',v_sku;
        end if;
      end if;
      if v_product_id is not null and exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.product_id=v_product_id
           and sp.supplier_sku is distinct from v_sku
      ) then
        v_product_id := null;
        v_code := 'HOMSCARD_' || v_sku || '_' || upper(substr(md5(p_supplier_id::text),1,8));
        select p.id into v_product_id from public.products p where p.product_code=v_code;
      end if;
      if v_product_id is not null and exists (
        select 1 from public.supplier_products sp
         where sp.product_id=v_product_id
           and (sp.supplier_id<>p_supplier_id or sp.supplier_sku is distinct from v_sku)
      ) then
        raise exception 'HOMSCARD_IMPORT_DETERMINISTIC_CODE_COLLISION for SKU %',v_sku;
      end if;
      if v_product_id is null then
        insert into public.products
          (product_code,category,name,description,price_usd,price_syp,is_active,sort_order,
           catalog_group,catalog_visible,markup_percent)
        values
          (v_code,v_category,v_name,'',0,0,false,9000,'homscard_imported',false,0)
        returning id into v_product_id;
        v_inserted := v_inserted + 1;
      end if;

      -- A non-preferred mapping cannot activate the checkout price triggers.
      insert into public.supplier_products
        (supplier_id,product_id,supplier_sku,unit_cost,currency,is_preferred,notes,input_schema)
      values
        (p_supplier_id,v_product_id,v_sku,greatest(v_cost,0),'USD',false,
         'Imported from HomsCard; sale disabled pending readiness review.','[]'::jsonb)
      on conflict do nothing;

      if exists (
        select 1 from public.supplier_products sp
         where sp.supplier_id=p_supplier_id and sp.supplier_sku=v_sku
           and sp.product_id=v_product_id
      ) then
        v_linked := v_linked + 1;
      else
        raise exception 'HOMSCARD_IMPORT_MAPPING_CONFLICT for SKU %',v_sku;
      end if;
    end if;

    -- Keep costs current for non-preferred imported mappings only. Preferred
    -- mappings remain owned by the existing guarded pricing sync below.
    update public.supplier_products
       set unit_cost=greatest(v_cost,0),currency='USD',updated_at=now()
     where supplier_id=p_supplier_id and supplier_sku=v_sku and is_preferred is false;

    insert into public.baran_homscard_import_registry
      (supplier_id,supplier_sku,product_id,source_name,source_category,source_type,classification_status,
       supplier_available,supplier_availability,pricing_ready,delivery_ready,input_ready,
       admin_enabled,admin_stopped,sale_enabled,source_params,source_qty_values,last_imported_at,updated_at)
    values
      (p_supplier_id,v_sku,v_product_id,v_name,v_source_category,v_source_type,v_classification_status,
       v_available,coalesce(v_item->>'supplier_availability','unknown'),
       false,false,false,false,false,false,
       coalesce(v_item->'params','[]'::jsonb),v_item->'qty_values',now(),now())
    on conflict (supplier_id,supplier_sku) do update set
      product_id=excluded.product_id,
      source_name=excluded.source_name,
      source_category=excluded.source_category,
      source_type=excluded.source_type,
      classification_status=excluded.classification_status,
      supplier_available=excluded.supplier_available,
      supplier_availability=excluded.supplier_availability,
      source_params=excluded.source_params,
      source_qty_values=excluded.source_qty_values,
      last_imported_at=now(),
      updated_at=now();
    v_registry := v_registry + 1;
  end loop;

  return jsonb_build_object(
    'inserted_products',v_inserted,
    'created_mappings',v_linked,
    'registry_rows',v_registry,
    'identity_conflicts',v_conflicts,
    'sale_enabled',0,
    'existing_product_prices_changed',0
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_link_shamcash_event_to_deposit_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.payment_method <> 'sham_cash'
     or new.transfer_reference is null
     or new.transfer_reference !~ '^[0-9]{1,30}$'
     or new.currency not in ('SYP','USD')
     or new.amount is null then
    return new;
  end if;

  update private.baran_payment_events e
     set deposit_request_id = new.id
   where e.provider_key = 'sham_cash'
     and e.deposit_request_id is null
     and e.safe_details->>'transaction_id' = new.transfer_reference
     and upper(coalesce(e.safe_details->>'currency','')) = new.currency
     and coalesce(e.safe_details->>'direction','') = 'incoming'
     and coalesce(e.safe_details->>'amount','') ~ '^[0-9]+([.][0-9]+)?$'
     and (e.safe_details->>'amount')::numeric = new.amount;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_mark_notification_read(p_notification_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  changed boolean := false;
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.baran_notifications
     set read_at = now()
   where id = p_notification_id
     and recipient_id = actor_id
     and audience = 'customer'
     and read_at is null;

  changed := found;
  return changed;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_notify_push_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  hook_secret text;
begin
  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'baran_push_webhook_secret'
  limit 1;

  if hook_secret is null or length(hook_secret) < 32 then
    return new;
  end if;

  perform net.http_post(
    url := 'https://yabpmdzsiuyxxkcqakfs.supabase.co/functions/v1/baran-push-dispatch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-baran-hook-secret', hook_secret
    ),
    body := jsonb_build_object('notification_id', new.id::text),
    timeout_milliseconds := 5000
  );
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_order_preflight(p_user_id uuid, p_product_code text, p_quantity integer, p_payment_currency text, p_player_id text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_product public.products%rowtype;
  v_wallet public.wallets%rowtype;
  v_rate numeric;
  v_price_usd numeric;
  v_total_usd numeric;
  v_total_syp numeric;
  v_due numeric;
  v_balance numeric;
  v_mapping record;
  v_snapshot record;
  v_cost numeric;
  v_cost_in_balance_currency numeric;
  v_supplier_ready boolean := false;
  v_checks jsonb := '[]'::jsonb;
  v_player text := nullif(btrim(coalesce(p_player_id,'')),'');
begin
  if p_user_id is null then raise exception 'Invalid user' using errcode='22023'; end if;
  if p_product_code is null or p_product_code !~ '^[A-Z0-9][A-Z0-9_-]{1,59}$' then
    raise exception 'Invalid product code' using errcode='22023';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 100 then
    raise exception 'Invalid quantity' using errcode='22023';
  end if;
  if p_payment_currency not in ('USD','SYP') then
    raise exception 'Invalid payment currency' using errcode='22023';
  end if;

  select * into v_product from public.products
  where product_code=p_product_code and is_active=true;
  if not found then
    return jsonb_build_object('success',true,'can_create_order',false,'can_purchase',false,
      'checks',jsonb_build_array(jsonb_build_object('code','PRODUCT_UNAVAILABLE','ok',false,'message','المنتج غير متاح حالياً.')));
  end if;
  v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PRODUCT_ACTIVE','ok',true,'message','المنتج موجود ومفعّل.'));

  if v_product.category='game' then
    if v_player is null or char_length(v_player)<3 or char_length(v_player)>100 then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PLAYER_ID_REQUIRED','ok',false,'message','أدخل معرّف اللاعب.'));
    elsif (left(p_product_code,5)='PUBG_' or left(p_product_code,9)='FREEFIRE_')
      and v_player !~ '^[0-9]{5,24}$' then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PLAYER_ID_INVALID','ok',false,'message','معرّف اللاعب يجب أن يكون من 5 إلى 24 رقماً.'));
    else
      v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PLAYER_ID_VALID','ok',true,'message','معرّف اللاعب مقبول شكلياً.'));
    end if;
  end if;

  select exchange_rate into v_rate from public.store_settings where id='main';
  v_price_usd := v_product.price_usd;
  if v_price_usd is null or v_price_usd<=0 then
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PRICE_NOT_APPROVED','ok',false,'message','سعر المنتج بالدولار غير معتمد.'));
  elsif v_rate is null or v_rate<=0 then
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','EXCHANGE_RATE_MISSING','ok',false,'message','سعر الصرف غير صالح.'));
  else
    v_total_usd := round(v_price_usd*p_quantity,2);
    v_total_syp := round(v_total_usd*v_rate,2);
    v_due := case when p_payment_currency='USD' then v_total_usd else v_total_syp end;
    select * into v_wallet from public.wallets where user_id=p_user_id;
    v_balance := case when p_payment_currency='USD' then coalesce(v_wallet.balance_usd,0) else coalesce(v_wallet.balance_syp,0) end;
    if v_balance < v_due then
      v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','INSUFFICIENT_WALLET','ok',false,'message','رصيد المحفظة لا يكفي للسعر الحالي.'));
    else
      v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','WALLET_BALANCE_OK','ok',true,'message','الرصيد يغطي السعر الحالي.'));
    end if;
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','PRICE_VALID','ok',true,'message','السعر وسعر الصرف صالحان.'));
  end if;

  for v_mapping in
    select sp.supplier_id,sp.supplier_sku,sp.unit_cost,sp.currency,s.name
    from public.supplier_products sp
    join public.suppliers s on s.id=sp.supplier_id and s.is_active=true
    where sp.product_id=v_product.id
    order by sp.is_preferred desc,sp.created_at asc
  loop
    if nullif(btrim(coalesce(v_mapping.supplier_sku,'')),'') is null then continue; end if;
    if v_mapping.unit_cost is null or v_mapping.unit_cost<0 then continue; end if;
    if not exists (
      select 1 from private.baran_supplier_api_configs c
      where c.supplier_id=v_mapping.supplier_id
        and c.integration_enabled=true and c.execution_enabled=true
        and c.connection_status='ready'
        and c.create_order_path is not null
        and c.auth_secret_name is not null
    ) then continue; end if;
    select b.balance,b.currency,b.status,b.checked_at into v_snapshot
    from private.baran_supplier_balance_snapshots b
    where b.supplier_id=v_mapping.supplier_id
      and b.checked_at>=now()-interval '10 minutes'
    order by b.checked_at desc limit 1;
    if not found or v_snapshot.status not in ('ok','low') or v_snapshot.balance is null then continue; end if;
    v_cost := v_mapping.unit_cost*p_quantity;
    if v_mapping.currency=v_snapshot.currency then
      v_cost_in_balance_currency := v_cost;
    elsif v_mapping.currency='USD' and v_snapshot.currency='SYP' and v_rate>0 then
      v_cost_in_balance_currency := v_cost*v_rate;
    elsif v_mapping.currency='SYP' and v_snapshot.currency='USD' and v_rate>0 then
      v_cost_in_balance_currency := v_cost/v_rate;
    else
      continue;
    end if;
    if v_snapshot.balance>=v_cost_in_balance_currency then
      v_supplier_ready := true;
      exit;
    end if;
  end loop;

  if v_supplier_ready then
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','SUPPLIER_READY','ok',true,'message','يوجد مورد مفعّل وربط جاهز وفحص رصيد حديث.'));
  else
    v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','SUPPLIER_NOT_READY','ok',false,'message','لا يوجد مورد يحقق شروط الربط وSKU وفحص الرصيد الحديث.'));
  end if;

  v_checks := v_checks || jsonb_build_array(jsonb_build_object('code','FULFILLMENT_GATE_CLOSED','ok',false,'message','مسار إرسال المورد والتحقق من النتيجة والاسترداد لم يكتمل بعد.'));
  return jsonb_build_object(
    'success',true,'mode','preflight_only','can_create_order',false,'can_purchase',false,
    'charged',false,'order_created',false,
    'product',jsonb_build_object('code',v_product.product_code,'name',v_product.name),
    'quote',case when v_total_usd is null then null else jsonb_build_object('total_usd',v_total_usd,'total_syp',v_total_syp,'payment_currency',p_payment_currency,'amount_due',v_due) end,
    'checks',v_checks,
    'message','اكتمل فحص الجاهزية الأولي. الشراء والخصم ما زالا مغلقين حتى اكتمال واختبار مسار تنفيذ المورد.'
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_owner_wallet_gateway(p_actor_id uuid, p_action text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_owner CONSTANT uuid := '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid;
  v_result jsonb;
BEGIN
  IF p_actor_id IS DISTINCT FROM v_owner THEN
    RAISE EXCEPTION 'غير مصرح: بوابة محفظة المالك فقط.' USING errcode='42501';
  END IF;

  IF p_action IS DISTINCT FROM 'submit_funding_request' THEN
    RAISE EXCEPTION 'إجراء غير مسموح.' USING errcode='22023';
  END IF;

  IF p_args IS NULL OR jsonb_typeof(p_args) <> 'object'
     OR (SELECT count(*) FROM pg_catalog.jsonb_object_keys(p_args)) <> 4
     OR NOT (p_args ?& ARRAY['p_amount','p_currency','p_transfer_reference','p_receipt_path']) THEN
    RAISE EXCEPTION 'حقول طلب تمويل المالك غير صحيحة.' USING errcode='22023';
  END IF;

  PERFORM pg_catalog.set_config('request.jwt.claim.sub', p_actor_id::text, true);
  PERFORM pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.jsonb_build_object('sub',p_actor_id::text,'role','authenticated')::text,
    true
  );

  SELECT public.baran_submit_owner_funding_request(
    (p_args->>'p_amount')::numeric,
    p_args->>'p_currency',
    p_args->>'p_transfer_reference',
    p_args->>'p_receipt_path'
  ) INTO v_result;

  RETURN coalesce(v_result,'{}'::jsonb);
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_post_verified_customer_deposit_to_treasury()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin_id uuid;
begin
  if new.status <> 'approved'
     or old.status is not distinct from new.status
     or new.request_source <> 'customer'
     or new.payment_method <> 'sham_cash'
     or new.amount is null or new.amount <= 0
     or new.currency not in ('USD','SYP') then
    return new;
  end if;

  select coalesce(new.reviewer_id, (
    select au.user_id from public.admin_users au
    order by au.created_at asc
    limit 1
  )) into v_admin_id;

  if v_admin_id is null then
    raise exception 'تعذر تحديد حساب الإدارة لتسجيل حوالة الخزنة.';
  end if;

  insert into public.admin_treasury_entries (
    entry_type, title, amount, currency, reference, notes, created_by
  ) values (
    'cash_in',
    'قبض شام كاش مؤكد — إيداع محفظة زبون',
    round(new.amount, 2),
    new.currency,
    'shamcash-deposit:' || new.id::text,
    'تسجيل تلقائي لحركة نقدية واردة بعد اعتماد طلب الإيداع. هذا قبض نقدي مقابل التزام رصيد للزبون، وليس مبيعاً أو ربحاً.',
    v_admin_id
  )
  on conflict (reference)
  where reference like 'shamcash-deposit:%'
  do nothing;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_post_wallet_advance_settlement_to_treasury()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.settled_at is not null or new.settled_at is null
     or new.transfer_reference is null or btrim(new.transfer_reference) = '' then
    return new;
  end if;

  insert into public.admin_treasury_entries
    (entry_type,title,amount,currency,reference,notes,created_by,created_at)
  values
    ('cash_in',
     'قبض حوالة شام كاش مقابل تسوية سلفة محفظة',
     round(new.amount,2),
     new.currency,
     'wallet-advance-settlement:' || new.id::text,
     'قبض نقدي موثق عند تسوية سلفة إدارية للمحفظة. رقم الحوالة: ' ||
       new.transfer_reference || '. لا يُضاف رصيد جديد للزبون ولا يُسجل مبيعاً أو ربحاً؛ رصيد الزبون سبق إضافته عند إنشاء السلفة.',
     new.created_by,
     new.settled_at)
  on conflict (reference)
    where reference like 'wallet-advance-settlement:%'
  do nothing;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_process_verified_shamcash_deposit(p_user_id uuid, p_amount numeric, p_currency text, p_transfer_reference text, p_dry_run boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_control record;
  v_request public.deposit_requests%rowtype;
  v_existing public.deposit_requests%rowtype;
  v_auto boolean;
  v_review_result jsonb;
  v_daily_limit numeric;
  v_daily_total numeric := 0;
  v_day_start timestamptz;
begin
  if p_user_id is null or not exists (
    select 1 from auth.users u where u.id=p_user_id and u.deleted_at is null
  ) then
    raise exception 'Customer account not found' using errcode='22023';
  end if;
  if p_transfer_reference is null or p_transfer_reference !~ '^[0-9]{1,30}$' then
    raise exception 'Invalid transfer reference' using errcode='22023';
  end if;
  if p_currency not in ('USD','SYP') or p_amount is null or p_amount<=0
     or (p_currency='SYP' and p_amount<>trunc(p_amount))
     or (p_currency='USD' and p_amount<>round(p_amount,2)) then
    raise exception 'Invalid amount or currency' using errcode='22023';
  end if;

  select integration_enabled,auto_credit_enabled,environment,
         daily_syp_limit,daily_usd_limit
    into v_control
  from private.baran_payment_provider_controls
  where provider_key='sham_cash'
  for update;

  if not found or not coalesce(v_control.integration_enabled,false) then
    raise exception 'ShamCash integration disabled' using errcode='55000';
  end if;

  select * into v_existing
  from public.deposit_requests
  where payment_method='sham_cash'
    and lower(btrim(transfer_reference))=lower(btrim(p_transfer_reference))
  limit 1;

  if found then
    return jsonb_build_object(
      'success',false,'duplicate',true,'request_id',v_existing.id,
      'status',v_existing.status,'wallet_credited',false,
      'message','Transfer reference already used'
    );
  end if;

  v_daily_limit := case when p_currency='SYP'
    then coalesce(v_control.daily_syp_limit,0)
    else coalesce(v_control.daily_usd_limit,0)
  end;

  v_day_start := date_trunc('day',now() at time zone 'Asia/Damascus')
                 at time zone 'Asia/Damascus';

  select coalesce(sum(amount),0) into v_daily_total
  from public.deposit_requests
  where payment_method='sham_cash'
    and currency=p_currency
    and status in ('pending','approved')
    and created_at>=v_day_start
    and created_at<v_day_start+interval '1 day';

  if v_daily_limit<=0 or v_daily_total+p_amount>v_daily_limit then
    return jsonb_build_object(
      'success',false,'duplicate',false,'daily_limit_exceeded',true,
      'currency',p_currency,'daily_limit',v_daily_limit,
      'daily_used',v_daily_total,'requested_amount',p_amount,
      'wallet_credited',false,'message','Daily deposit limit reached'
    );
  end if;

  v_auto := coalesce(v_control.auto_credit_enabled,false)
            and coalesce(v_control.environment,'unconfigured')='live';

  if p_dry_run then
    return jsonb_build_object(
      'success',true,'dry_run',true,'duplicate',false,
      'would_create_status',case when v_auto then 'approved' else 'pending' end,
      'would_auto_credit',v_auto,
      'currency',p_currency,'daily_limit',v_daily_limit,
      'daily_used',v_daily_total,'daily_remaining',v_daily_limit-v_daily_total,
      'environment',coalesce(v_control.environment,'unconfigured')
    );
  end if;

  insert into public.deposit_requests(
    user_id,payment_method,amount,currency,transfer_reference,
    receipt_path,status,request_source,reviewer_type
  ) values (
    p_user_id,'sham_cash',p_amount,p_currency,p_transfer_reference,
    null,'pending','customer','admin'
  )
  on conflict (payment_method,(lower(btrim(transfer_reference)))) do nothing
  returning * into v_request;

  if v_request.id is null then
    select * into v_existing
    from public.deposit_requests
    where payment_method='sham_cash'
      and lower(btrim(transfer_reference))=lower(btrim(p_transfer_reference))
    limit 1;
    return jsonb_build_object(
      'success',false,'duplicate',true,'request_id',v_existing.id,
      'status',v_existing.status,'wallet_credited',false,
      'message','Transfer reference already used'
    );
  end if;

  if v_auto then
    v_review_result := public.baran_system_approve_verified_shamcash_deposit(v_request.id);
    return jsonb_build_object(
      'success',true,'duplicate',false,'request_id',v_request.id,
      'status','approved','wallet_credited',true,
      'amount',p_amount,'currency',p_currency,
      'mode','automatic','review',v_review_result
    );
  end if;

  return jsonb_build_object(
    'success',true,'duplicate',false,'request_id',v_request.id,
    'status','pending','wallet_credited',false,
    'amount',p_amount,'currency',p_currency,
    'mode','manual_fallback'
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_purchase_control_allows(p_game text, p_supplier text, p_product_sku text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((
    select bool_and(c.enabled)
    from private.baran_purchase_controls c
    where (c.scope = 'store' and c.scope_key = 'checkout')
       or (c.scope = 'supplier' and c.scope_key = lower(coalesce(p_supplier,'')))
       or (c.scope = 'game' and c.scope_key = lower(coalesce(p_game,'')))
       or (c.scope = 'product' and c.scope_key = coalesce(p_product_sku,''))
  ), false)
  and (
    select count(*) = 4
    from private.baran_purchase_controls c
    where (c.scope = 'store' and c.scope_key = 'checkout')
       or (c.scope = 'supplier' and c.scope_key = lower(coalesce(p_supplier,'')))
       or (c.scope = 'game' and c.scope_key = lower(coalesce(p_game,'')))
       or (c.scope = 'product' and c.scope_key = coalesce(p_product_sku,''))
  );
$function$;
CREATE OR REPLACE FUNCTION public.baran_purchase_controls_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'scope', c.scope, 'scope_key', c.scope_key, 'enabled', c.enabled,
    'note', c.note, 'updated_at', c.updated_at
  ) order by c.scope, c.scope_key), '[]'::jsonb)
  from private.baran_purchase_controls c;
$function$;
CREATE OR REPLACE FUNCTION public.baran_receive_shamcash_webhook(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_enabled boolean;
  v_total integer;
  v_inserted integer := 0;
begin
  -- Authorization is enforced by EXECUTE privileges: only service_role has access.
  -- Do not rely on request.jwt.claim.role because Supabase secret API keys do not
  -- necessarily populate that legacy claim in PostgREST requests.
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_event_batch' using errcode = '22023';
  end if;

  v_total := jsonb_array_length(p_rows);
  if v_total < 1 or v_total > 500 then
    raise exception 'invalid_event_count' using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as x(
      provider_event_id text,
      event_type text,
      payload_sha256 text,
      safe_details jsonb
    )
    where coalesce(length(x.provider_event_id), 0) not between 1 and 200
       or x.event_type not in ('transactions', 'invoice')
       or x.payload_sha256 !~ '^[a-f0-9]{64}$'
       or jsonb_typeof(x.safe_details) <> 'object'
  ) then
    raise exception 'invalid_event_row' using errcode = '22023';
  end if;

  select c.integration_enabled into v_enabled
  from private.baran_payment_provider_controls as c
  where c.provider_key = 'sham_cash';

  if coalesce(v_enabled, false) is not true then
    raise exception 'provider_integration_disabled' using errcode = '55000';
  end if;

  insert into private.baran_payment_events (
    provider_key, provider_event_id, event_type, processing_status, payload_sha256, safe_details
  )
  select 'sham_cash', x.provider_event_id, x.event_type, 'review_required', x.payload_sha256, x.safe_details
  from jsonb_to_recordset(p_rows) as x(
    provider_event_id text,
    event_type text,
    payload_sha256 text,
    safe_details jsonb
  )
  on conflict (provider_key, provider_event_id) do nothing;

  get diagnostics v_inserted = row_count;
  return jsonb_build_object(
    'received', v_total,
    'newly_recorded', v_inserted,
    'duplicates', v_total - v_inserted,
    'automatic_credit', false
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_record_login_failure(p_identifier_hash text, p_ip_hash text, p_user_agent text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_identifier_count integer;
  v_ip_count integer;
begin
  if p_identifier_hash is null or p_identifier_hash !~ '^[0-9a-f]{64}$'
     or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid security telemetry payload' using errcode = '22023';
  end if;
  delete from public.customer_auth_attempts
  where created_at < pg_catalog.now() - interval '7 days';
  select count(*) into v_identifier_count
  from public.customer_auth_attempts
  where identifier_hash = p_identifier_hash
    and created_at >= pg_catalog.now() - interval '15 minutes';
  select count(*) into v_ip_count
  from public.customer_auth_attempts
  where ip_hash = p_ip_hash
    and created_at >= pg_catalog.now() - interval '15 minutes';
  if v_identifier_count >= 8 or v_ip_count >= 40 then
    return pg_catalog.jsonb_build_object('accepted',false,'rate_limited',true);
  end if;
  insert into public.customer_auth_attempts(identifier_hash,ip_hash)
  values (p_identifier_hash,p_ip_hash);
  insert into public.customer_security_events(user_id,actor_id,event_type,severity,details)
  values (
    null, null, 'login_failed_reported',
    case when v_identifier_count >= 2 or v_ip_count >= 8 then 'warning' else 'info' end,
    pg_catalog.jsonb_build_object(
      'source','client_reported_auth_error',
      'identifier_hash',p_identifier_hash,
      'ip_hash',p_ip_hash,
      'user_agent',pg_catalog.left(coalesce(p_user_agent,''),250),
      'reports_for_identifier_15m',v_identifier_count + 1,
      'reports_for_ip_15m',v_ip_count + 1,
      'verified_by_auth_server',false
    )
  );
  return pg_catalog.jsonb_build_object('accepted',true,'rate_limited',false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_record_order_created_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.order_status_events
    (order_id,old_status,new_status,customer_message,changed_by,created_at)
  values
    (new.id,null,new.status,'تم استلام طلبك بنجاح، وسيتم مراجعته من فريق Baran Game.',null,coalesce(new.created_at,now()));
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_refund_failed_supplier_order(p_order_id uuid, p_reason text DEFAULT 'تعذر تنفيذ الطلب لدى المورد'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_fulfillment public.order_fulfillment%rowtype;
  v_existing uuid;
  v_amount numeric;
  v_currency text;
  v_tx_id uuid;
  v_admin_id uuid;
begin
  if p_order_id is null or length(btrim(coalesce(p_reason,''))) < 3 or length(p_reason) > 500 then
    raise exception 'بيانات الاسترداد غير صحيحة' using errcode='22023';
  end if;

  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;

  select * into v_fulfillment from public.order_fulfillment where order_id=p_order_id for update;
  if not found or v_fulfillment.supplier_status <> 'failed' then
    raise exception 'لا يمكن الاسترداد قبل تأكيد فشل المورد' using errcode='55000';
  end if;
  if v_order.status='completed' then
    raise exception 'الطلب مكتمل ولا يمكن استرداده بهذه الآلية' using errcode='55000';
  end if;

  select id into v_existing from public.wallet_transactions
   where order_id=p_order_id and transaction_type='order_refund'
   limit 1;
  if v_existing is not null then
    update public.order_fulfillment
       set refund_status='completed', refund_transaction_id=v_existing,
           dispatch_state='refunded', updated_at=now()
     where order_id=p_order_id;
    return jsonb_build_object('success',true,'already_refunded',true,'transaction_id',v_existing);
  end if;

  v_currency := v_order.payment_currency;
  v_amount := case when v_currency='USD' then v_order.total_price_usd
                   when v_currency='SYP' then v_order.total_price_syp else null end;
  if v_amount is null or v_amount <= 0 then
    raise exception 'قيمة الاسترداد غير صالحة' using errcode='22023';
  end if;

  update public.wallets
     set balance_usd = case when v_currency='USD' then balance_usd + v_amount else balance_usd end,
         balance_syp = case when v_currency='SYP' then balance_syp + v_amount else balance_syp end
   where user_id=v_order.user_id;
  if not found then raise exception 'محفظة الزبون غير موجودة' using errcode='P0002'; end if;

  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,order_id)
  values(v_order.user_id,v_amount,v_currency,'order_refund',
    'استرداد طلب فشل لدى المورد #'||left(p_order_id::text,8)||' — '||left(btrim(p_reason),300),p_order_id)
  returning id into v_tx_id;

  select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;

  update public.order_fulfillment
     set refund_status='completed', refund_transaction_id=v_tx_id,
         dispatch_state='refunded', failure_reason=left(btrim(p_reason),500), updated_at=now()
   where order_id=p_order_id;

  update public.orders set status='rejected' where id=p_order_id and status<>'completed';

  insert into public.order_status_events(order_id,old_status,new_status,customer_message,changed_by)
  values(p_order_id,v_order.status,'rejected',
    'تعذر تنفيذ الطلب وتمت إعادة المبلغ إلى محفظتك.',v_admin_id);

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_fulfillment.supplier_id,p_order_id,'refund','warning',
    'تمت إعادة مبلغ الطلب بعد تأكيد فشل المورد',
    jsonb_build_object('transaction_id',v_tx_id,'currency',v_currency,'amount',v_amount));

  return jsonb_build_object('success',true,'already_refunded',false,
    'transaction_id',v_tx_id,'amount',v_amount,'currency',v_currency);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_refund_failed_supplier_order_authorized(p_order_id uuid, p_reason text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_result jsonb;
begin
  if p_actor_id is null
     or not exists (
       select 1 from public.admin_users a where a.user_id = p_actor_id
     ) then
    raise exception 'Not authorized to refund supplier orders'
      using errcode = '42501';
  end if;

  v_result := public.baran_refund_failed_supplier_order(p_order_id, p_reason);
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_set_purchase_control(p_scope text, p_scope_key text, p_enabled boolean, p_reason text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_old boolean;
  v_key text := lower(btrim(coalesce(p_scope_key,'')));
BEGIN
  IF coalesce(auth.jwt()->>'role','') <> 'service_role' THEN
    RAISE EXCEPTION 'service role required' USING errcode='42501';
  END IF;
  IF p_actor_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.admin_users a WHERE a.user_id=p_actor_id
  ) THEN
    RAISE EXCEPTION 'admin actor required' USING errcode='42501';
  END IF;
  IF p_reason IS NULL OR length(btrim(p_reason))<5 OR length(p_reason)>500 THEN
    RAISE EXCEPTION 'A reason of 5-500 characters is required' USING errcode='22023';
  END IF;
  IF p_scope NOT IN ('store','supplier','game','product') OR
     NOT (
       (p_scope='store' AND v_key='checkout') OR
       (p_scope='supplier' AND v_key='homscard') OR
       (p_scope='game' AND v_key IN ('freefire','pubg','jawaker')) OR
       (p_scope='product' AND v_key ~ '^[0-9]{1,10}$')
     ) THEN
    RAISE EXCEPTION 'Unknown purchase control' USING errcode='22023';
  END IF;

  INSERT INTO private.baran_purchase_controls(scope,scope_key,enabled,note)
  VALUES(p_scope,v_key,false,'Created for an administrator-selected HomsCard SKU')
  ON CONFLICT(scope,scope_key) DO NOTHING;

  SELECT enabled INTO v_old
    FROM private.baran_purchase_controls
   WHERE scope=p_scope AND scope_key=v_key
   FOR UPDATE;

  UPDATE private.baran_purchase_controls
     SET enabled=p_enabled,note=btrim(p_reason),updated_by=p_actor_id,updated_at=now()
   WHERE scope=p_scope AND scope_key=v_key;

  INSERT INTO private.baran_purchase_control_events(
    scope,scope_key,old_enabled,new_enabled,reason,actor_id
  ) VALUES(p_scope,v_key,v_old,p_enabled,btrim(p_reason),p_actor_id);

  RETURN jsonb_build_object('success',true,'scope',p_scope,'scope_key',v_key,'enabled',p_enabled);
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_find_user(p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user auth.users%rowtype;
begin
  if auth.uid() is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  if p_email is null or length(btrim(p_email)) < 5 or length(btrim(p_email)) > 254
     or btrim(p_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'البريد الإلكتروني غير صالح' using errcode='22023';
  end if;
  select * into v_user from auth.users
  where lower(email) = lower(btrim(p_email)) and deleted_at is null
  limit 1;
  if not found then
    return jsonb_build_object('found',false);
  end if;
  if v_user.id = '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    return jsonb_build_object('found',true,'is_owner',true,'email',v_user.email);
  end if;
  return jsonb_build_object(
    'found',true,'is_owner',false,'user_id',v_user.id,'email',v_user.email,
    'already_moderator',exists(select 1 from public.baran_staff_roles r where r.user_id=v_user.id and r.is_active)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_find_user_internal(p_actor_id uuid, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user auth.users%rowtype;
begin
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  if p_email is null or length(btrim(p_email)) < 5 or length(btrim(p_email)) > 254
     or btrim(p_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'البريد الإلكتروني غير صالح' using errcode='22023';
  end if;
  select * into v_user from auth.users
  where lower(email) = lower(btrim(p_email)) and deleted_at is null
  limit 1;
  if not found then
    return jsonb_build_object('found',false);
  end if;
  if v_user.id = '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    return jsonb_build_object('found',true,'is_owner',true,'email',v_user.email);
  end if;
  return jsonb_build_object(
    'found',true,'is_owner',false,'user_id',v_user.id,'email',v_user.email,
    'already_moderator',exists(select 1 from public.baran_staff_roles r where r.user_id=v_user.id and r.is_active)
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  if auth.uid() is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', r.user_id,
    'email', u.email,
    'role', r.role,
    'is_active', r.is_active,
    'created_at', r.created_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_result
  from public.baran_staff_roles r
  join auth.users u on u.id = r.user_id;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_list_internal(p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb;
begin
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', r.user_id,
    'email', u.email,
    'role', r.role,
    'is_active', r.is_active,
    'created_at', r.created_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_result
  from public.baran_staff_roles r
  join auth.users u on u.id = r.user_id;
  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_set_moderator(p_email text, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user auth.users%rowtype;
begin
  if auth.uid() is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  if p_enabled is null or p_email is null or length(btrim(p_email)) < 5 or length(btrim(p_email)) > 254 then
    raise exception 'بيانات تعيين المشرف غير صحيحة' using errcode='22023';
  end if;
  select * into v_user from auth.users
  where lower(email)=lower(btrim(p_email)) and deleted_at is null
  limit 1;
  if not found then raise exception 'لم يتم العثور على حساب بهذا البريد' using errcode='P0002'; end if;
  if v_user.id = auth.uid() then raise exception 'لا يمكن تغيير صلاحية المالك' using errcode='42501'; end if;

  if p_enabled then
    insert into public.baran_staff_roles(user_id,role,is_active,created_by,updated_at)
    values(v_user.id,'moderator',true,auth.uid(),now())
    on conflict(user_id) do update set role='moderator',is_active=true,updated_at=now();
  else
    update public.baran_staff_roles set is_active=false,updated_at=now()
    where user_id=v_user.id and is_active=true;
  end if;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),case when p_enabled then 'moderator_assigned' else 'moderator_revoked' end,
    'staff',v_user.id::text,jsonb_build_object('email',v_user.email,'role','moderator'));
  return jsonb_build_object('success',true,'email',v_user.email,'is_active',p_enabled);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_staff_set_moderator_internal(p_actor_id uuid, p_email text, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user auth.users%rowtype;
begin
  if p_actor_id is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'صلاحية المالك مطلوبة' using errcode='42501';
  end if;
  if p_enabled is null or p_email is null or length(btrim(p_email)) < 5 or length(btrim(p_email)) > 254 then
    raise exception 'بيانات تعيين المشرف غير صحيحة' using errcode='22023';
  end if;
  select * into v_user from auth.users
  where lower(email)=lower(btrim(p_email)) and deleted_at is null
  limit 1;
  if not found then raise exception 'لم يتم العثور على حساب بهذا البريد' using errcode='P0002'; end if;
  if v_user.id = p_actor_id then raise exception 'لا يمكن تغيير صلاحية المالك' using errcode='42501'; end if;

  if p_enabled then
    insert into public.baran_staff_roles(user_id,role,is_active,created_by,updated_at)
    values(v_user.id,'moderator',true,p_actor_id,now())
    on conflict(user_id) do update set role='moderator',is_active=true,updated_at=now();
  else
    update public.baran_staff_roles set is_active=false,updated_at=now()
    where user_id=v_user.id and is_active=true;
  end if;

  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_actor_id,case when p_enabled then 'moderator_assigned' else 'moderator_revoked' end,
    'staff',v_user.id::text,jsonb_build_object('email',v_user.email,'role','moderator'));
  return jsonb_build_object('success',true,'email',v_user.email,'is_active',p_enabled);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_submit_owner_funding_request(p_amount numeric, p_currency text, p_transfer_reference text, p_receipt_path text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if auth.uid() is distinct from '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid then
    raise exception 'هذه الخدمة متاحة لمالك المتجر فقط.';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000000000
     or p_currency not in ('USD','SYP')
     or (p_currency='SYP' and p_amount <> trunc(p_amount))
     or (p_currency='USD' and round(p_amount,2) <> p_amount)
     or p_transfer_reference is null
     or length(btrim(p_transfer_reference)) not between 3 and 120
     or p_receipt_path is null
     or p_receipt_path not like auth.uid()::text || '/%' then
    raise exception 'تحقق من المبلغ والعملة ورقم العملية وصورة الإشعار.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id='shamcash-receipts' and o.name=p_receipt_path
  ) then
    raise exception 'لم يتم العثور على صورة إثبات التحويل المرفوعة.';
  end if;
  insert into public.deposit_requests(
    user_id,payment_method,amount,currency,transfer_reference,receipt_path,status,request_source
  ) values (
    auth.uid(),'sham_cash',p_amount,p_currency,btrim(p_transfer_reference),p_receipt_path,'pending','owner_wallet'
  ) returning id into v_id;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(auth.uid(),'owner_wallet_funding_submitted','deposit_request',v_id::text,
    jsonb_build_object('amount',p_amount,'currency',p_currency,'transfer_reference',btrim(p_transfer_reference)));
  return jsonb_build_object('success',true,'request_id',v_id,'status','pending');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_commit_balance_poll_success(p_supplier_id uuid, p_claim_token text, p_balance numeric, p_currency text, p_http_status integer, p_details jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance_result jsonb;
  v_details jsonb;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or p_http_status is null or p_http_status<200 or p_http_status>299
     or p_balance is null or p_balance<0
     or p_balance::text in ('NaN','Infinity','-Infinity')
     or p_currency is null or p_currency not in ('USD','SYP') then
    raise exception 'Invalid HomsCard balance poll success payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    raise exception 'HomsCard balance poll claim is stale or expired' using errcode='40001';
  end if;
  if v_config.balance_poll_enabled is not true then
    raise exception 'HomsCard balance polling was disabled during request' using errcode='55000';
  end if;
  if v_config.integration_enabled is not true
     or v_config.balance_currency is distinct from p_currency then
    raise exception 'HomsCard balance poll configuration changed during request' using errcode='22023';
  end if;

  v_details := case
    when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object'
      and length(coalesce(p_details,'{}'::jsonb)::text)<=2000
    then coalesce(p_details,'{}'::jsonb)
    else jsonb_build_object('source','homscard_scheduled_profile_poll','http_status',p_http_status)
  end;

  -- Record the balance snapshot only. Poll success is not a health probe and
  -- must never promote checkout connection_status to ready.
  v_balance_result := public.baran_supplier_record_balance(
    p_supplier_id,p_balance,p_currency,v_details
  );
  if coalesce((v_balance_result->>'success')::boolean,false) is not true then
    raise exception 'Existing supplier balance RPC did not confirm success' using errcode='P0001';
  end if;

  update private.baran_supplier_api_configs
     set balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'success',true,
    'status',coalesce(v_balance_result->>'status','recorded')
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_finalize_order(p_order_id uuid, p_result text, p_supplier_reference text DEFAULT NULL::text, p_supplier_unit_cost numeric DEFAULT NULL::numeric, p_cost_currency text DEFAULT NULL::text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_total_cost numeric;
  v_refund jsonb;
  v_attempt_id uuid;
  v_attempt_uuid uuid;
  v_attempt_status text;
begin
  if p_order_id is null or p_result not in ('succeeded','failed','unknown') then
    raise exception 'نتيجة المورد غير صالحة' using errcode='22023';
  end if;

  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found or v_f.supplier_id is null or v_f.supplier_order_uuid is null then
    raise exception 'لا توجد هوية مورد موثقة لهذا الطلب' using errcode='55000';
  end if;

  select a.id,a.supplier_order_uuid,a.attempt_status
    into v_attempt_id,v_attempt_uuid,v_attempt_status
    from private.baran_supplier_order_attempts a
   where a.order_id=p_order_id and a.supplier_id=v_f.supplier_id
   order by a.attempt_number desc limit 1 for update;

  if v_attempt_id is null or v_attempt_uuid is distinct from v_f.supplier_order_uuid then
    raise exception 'محاولة المورد لا تطابق UUID المسجل للطلب' using errcode='55000';
  end if;

  if v_attempt_status='succeeded' and p_result<>'succeeded' then
    raise exception 'تم تسجيل نجاح المورد مسبقاً ولا يمكن تحويل الطلب إلى فشل' using errcode='55000';
  end if;

  if v_f.refund_status='completed' or v_f.dispatch_state='refunded' then
    return jsonb_build_object('success',true,'duplicate',true,'result','refunded');
  end if;
  if v_order.status='completed' then
    return jsonb_build_object('success',true,'duplicate',true,'result','succeeded');
  end if;

  if p_result='unknown' then
    update private.baran_supplier_order_attempts
       set attempt_status='unknown',
           error_message=left(coalesce(p_reason,'نتيجة المورد غير محسومة'),500)
     where id=v_attempt_id;

    update public.order_fulfillment
       set supplier_status='processing',dispatch_state='awaiting_result',
           next_retry_at=now()+interval '1 minute',
           failure_reason=left(coalesce(p_reason,'بانتظار تأكيد المورد'),500),
           updated_at=now()
     where order_id=p_order_id;

    if v_order.status<>'awaiting_supplier' then
      update public.orders set status='awaiting_supplier' where id=p_order_id;
      insert into public.order_status_events(order_id,old_status,new_status,customer_message)
      values(p_order_id,v_order.status,'awaiting_supplier',
        'نتيجة المورد غير محسومة؛ نتحقق من العملية قبل أي إعادة إرسال أو استرداد.');
    end if;

    return jsonb_build_object('success',true,'result','unknown','refunded',false,
      'message','تم تعليق الطلب للتحقق. لم يتم استرداد المبلغ أو إعادة الإرسال.');
  elsif p_result='failed' then
    update private.baran_supplier_order_attempts
       set attempt_status='failed',
           supplier_reference=nullif(btrim(coalesce(p_supplier_reference,'')),''),
           error_message=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),
           completed_at=now()
     where id=v_attempt_id;

    update public.order_fulfillment
       set supplier_status='failed',dispatch_state='failed',
           refund_status='pending',
           failure_reason=left(coalesce(p_reason,'أكد المورد فشل التنفيذ'),500),
           updated_at=now()
     where order_id=p_order_id;

    v_refund:=public.baran_refund_failed_supplier_order(
      p_order_id,coalesce(p_reason,'أكد المورد فشل التنفيذ')
    );
    return jsonb_build_object('success',true,'result','failed','refund',v_refund);
  else
    if p_supplier_reference is null or length(btrim(p_supplier_reference))<1
       or length(p_supplier_reference)>160
       or p_supplier_unit_cost is null or p_supplier_unit_cost<0
       or p_cost_currency not in ('USD','SYP')
       or coalesce(v_order.exchange_rate,0)<=0 then
      raise exception 'بيانات نجاح المورد أو تكلفة التنفيذ غير مكتملة' using errcode='22023';
    end if;

    v_total_cost:=round(p_supplier_unit_cost*v_order.quantity,8);

    update private.baran_supplier_order_attempts
       set attempt_status='succeeded',
           supplier_reference=p_supplier_reference,
           http_status=200,error_message=null,completed_at=now()
     where id=v_attempt_id;

    update public.order_fulfillment
       set supplier_reference=p_supplier_reference,
           supplier_status='completed',
           supplier_unit_cost=p_supplier_unit_cost,
           supplier_total_cost=v_total_cost,
           supplier_cost_currency=p_cost_currency,
           supplier_cost_exchange_rate=v_order.exchange_rate,
           dispatch_state='succeeded',
           refund_status='not_required',
           next_retry_at=null,failure_reason=null,updated_at=now()
     where order_id=p_order_id;

    update public.orders set status='completed' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'completed','تم تنفيذ طلبك بنجاح لدى المورد.');

    return jsonb_build_object('success',true,'result','succeeded',
      'supplier_reference',p_supplier_reference,
      'supplier_total_cost',v_total_cost,'cost_currency',p_cost_currency);
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_supplier_id uuid;
  v_supplier_name text;
  v_sku text;
  v_unit_cost numeric;
  v_cost_currency text;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance numeric;
  v_balance_currency text;
  v_balance_status text;
  v_estimated_cost numeric;
  v_attempt integer;
  v_key text;
  v_attempt_id uuid;
begin
  if p_order_id is null then raise exception 'معرّف الطلب غير صحيح' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'لا يمكن إرسال طلب نهائي إلى المورد' using errcode='55000';
  end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found then
    insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
    values(p_order_id,'not_sent','not_queued') returning * into v_f;
  end if;

  if v_f.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    return jsonb_build_object('success',false,'blocked',true,'dispatch_state',v_f.dispatch_state,
      'message','الطلب لديه محاولة قائمة أو نتيجة نهائية؛ لن نكرر الإرسال.');
  end if;

  select sp.supplier_id,s.name,sp.supplier_sku,sp.unit_cost,sp.currency
    into v_supplier_id,v_supplier_name,v_sku,v_unit_cost,v_cost_currency
  from public.supplier_products sp
  join public.products p on p.id=sp.product_id
  join public.suppliers s on s.id=sp.supplier_id
  where p.product_code=v_order.product_code and p.is_active=true and s.is_active=true
  order by sp.is_preferred desc,sp.created_at asc
  limit 1;
  if v_supplier_id is null then
    update public.order_fulfillment set dispatch_state='manual_review',
      failure_reason='لا يوجد مورد فعّال مربوط بهذا المنتج',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'message','لا يوجد مورد فعّال مربوط بهذا المنتج.');
  end if;

  select * into v_config from private.baran_supplier_api_configs
   where supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status<>'ready' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='ربط API المورد غير جاهز أو التنفيذ التلقائي متوقف',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,'message','ربط API المورد غير جاهز. بقي الطلب دون إرسال.');
  end if;

  select b.balance,b.currency,b.status into v_balance,v_balance_currency,v_balance_status
  from private.baran_supplier_balance_snapshots b
  where b.supplier_id=v_supplier_id and b.checked_at>=now()-interval '10 minutes'
  order by b.checked_at desc limit 1;
  if v_balance is null or v_balance_status not in ('ok','low') then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='لا يوجد فحص رصيد حديث وآمن لدى المورد',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','يلزم فحص رصيد المورد خلال آخر 10 دقائق قبل الإرسال. لم يتم إرسال الطلب.');
  end if;

  v_estimated_cost:=v_unit_cost*v_order.quantity;
  if v_cost_currency<>v_balance_currency then
    if v_cost_currency='USD' and v_balance_currency='SYP' then
      v_estimated_cost:=v_estimated_cost*v_order.exchange_rate;
    elsif v_cost_currency='SYP' and v_balance_currency='USD' then
      v_estimated_cost:=v_estimated_cost/v_order.exchange_rate;
    end if;
  end if;
  if v_balance<v_estimated_cost then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='رصيد المورد غير كافٍ للتكلفة التقديرية',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','رصيد المورد لا يكفي للتكلفة التقديرية. لم يتم إرسال الطلب.');
  end if;

  v_attempt:=coalesce(v_f.dispatch_attempt_count,0)+1;
  v_key:='baran-order:'||p_order_id::text;
  insert into private.baran_supplier_order_attempts(
    order_id,supplier_id,attempt_number,idempotency_key,attempt_status
  ) values(p_order_id,v_supplier_id,v_attempt,v_key,'prepared')
  returning id into v_attempt_id;

  update public.order_fulfillment set supplier_id=v_supplier_id,supplier_status='not_sent',
    dispatch_state='queued',dispatch_attempt_count=v_attempt,last_dispatch_at=now(),
    idempotency_key=v_key,refund_status='not_required',failure_reason=null,updated_at=now()
  where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
    update public.orders set status='awaiting_supplier' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'awaiting_supplier','تم تجهيز الطلب للإرسال إلى المورد.');
  end if;

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_supplier_id,p_order_id,'order_submit','info','تم تجهيز طلب المورد ولم يتم إرساله من قاعدة البيانات',
    jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_attempt,'idempotency_key',v_key,
      'estimated_cost',v_estimated_cost,'balance',v_balance,'currency',v_balance_currency));

  return jsonb_build_object('success',true,'queued',true,'attempt_id',v_attempt_id,
    'attempt_number',v_attempt,'idempotency_key',v_key,'supplier_id',v_supplier_id,
    'supplier_name',v_supplier_name,'supplier_sku',v_sku,'estimated_cost',v_estimated_cost,
    'balance',v_balance,'balance_currency',v_balance_currency,
    'message','تم تجهيز الطلب والتحقق من الرصيد. يلزم موصل API خارجي لإرساله فعلياً.');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_prepare_order(p_order_id uuid, p_verified_supplier_unit_cost numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.orders%rowtype;
  v_f public.order_fulfillment%rowtype;
  v_supplier_id uuid;
  v_supplier_name text;
  v_sku text;
  v_unit_cost numeric;
  v_cost_currency text;
  v_config private.baran_supplier_api_configs%rowtype;
  v_balance numeric;
  v_balance_currency text;
  v_balance_status text;
  v_estimated_cost numeric;
  v_attempt integer;
  v_key text;
  v_attempt_id uuid;
begin
  if p_order_id is null then raise exception 'معرّف الطلب غير صحيح' using errcode='22023'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'الطلب غير موجود' using errcode='P0002'; end if;
  if v_order.status in ('completed','rejected','cancelled') then
    raise exception 'لا يمكن إرسال طلب نهائي إلى المورد' using errcode='55000';
  end if;

  select * into v_f from public.order_fulfillment where order_id=p_order_id for update;
  if not found then
    insert into public.order_fulfillment(order_id,supplier_status,dispatch_state)
    values(p_order_id,'not_sent','not_queued') returning * into v_f;
  end if;

  if v_f.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    return jsonb_build_object('success',false,'blocked',true,'dispatch_state',v_f.dispatch_state,
      'message','الطلب لديه محاولة قائمة أو نتيجة نهائية؛ لن نكرر الإرسال.');
  end if;

  select sp.supplier_id,s.name,sp.supplier_sku,sp.unit_cost,sp.currency
    into v_supplier_id,v_supplier_name,v_sku,v_unit_cost,v_cost_currency
  from public.supplier_products sp
  join public.products p on p.id=sp.product_id
  join public.suppliers s on s.id=sp.supplier_id
  where p.product_code=v_order.product_code and p.is_active=true and s.is_active=true
  order by sp.is_preferred desc,sp.created_at asc
  limit 1;
  if v_supplier_id is null then
    update public.order_fulfillment set dispatch_state='manual_review',
      failure_reason='لا يوجد مورد فعّال مربوط بهذا المنتج',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'message','لا يوجد مورد فعّال مربوط بهذا المنتج.');
  end if;

  select * into v_config from private.baran_supplier_api_configs
   where supplier_id=v_supplier_id for update;
  if not found or not v_config.integration_enabled or not v_config.execution_enabled
     or v_config.connection_status<>'ready' then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='ربط API المورد غير جاهز أو التنفيذ التلقائي متوقف',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,'message','ربط API المورد غير جاهز. بقي الطلب دون إرسال.');
  end if;

  select b.balance,b.currency,b.status into v_balance,v_balance_currency,v_balance_status
  from private.baran_supplier_balance_snapshots b
  where b.supplier_id=v_supplier_id and b.checked_at>=now()-interval '10 minutes'
  order by b.checked_at desc limit 1;
  if v_balance is null or v_balance_status not in ('ok','low') then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='لا يوجد فحص رصيد حديث وآمن لدى المورد',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','يلزم فحص رصيد المورد خلال آخر 10 دقائق قبل الإرسال. لم يتم إرسال الطلب.');
  end if;


  IF p_verified_supplier_unit_cost IS NULL
     OR p_verified_supplier_unit_cost<=0
     OR p_verified_supplier_unit_cost::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'تكلفة المورد المباشرة غير صالحة' USING errcode='22023';
  END IF;
  v_estimated_cost:=p_verified_supplier_unit_cost*v_order.quantity;
  if v_cost_currency<>v_balance_currency then
    if v_cost_currency='USD' and v_balance_currency='SYP' then
      v_estimated_cost:=v_estimated_cost*v_order.exchange_rate;
    elsif v_cost_currency='SYP' and v_balance_currency='USD' then
      v_estimated_cost:=v_estimated_cost/v_order.exchange_rate;
    end if;
  end if;
  if v_balance<v_estimated_cost then
    update public.order_fulfillment set supplier_id=v_supplier_id,dispatch_state='manual_review',
      failure_reason='رصيد المورد غير كافٍ للتكلفة التقديرية',updated_at=now()
    where order_id=p_order_id;
    return jsonb_build_object('success',false,'blocked',true,'supplier_id',v_supplier_id,
      'supplier_name',v_supplier_name,'supplier_sku',v_sku,
      'message','رصيد المورد لا يكفي للتكلفة التقديرية. لم يتم إرسال الطلب.');
  end if;

  v_attempt:=coalesce(v_f.dispatch_attempt_count,0)+1;
  v_key:='baran-order:'||p_order_id::text;
  insert into private.baran_supplier_order_attempts(
    order_id,supplier_id,attempt_number,idempotency_key,attempt_status
  ) values(p_order_id,v_supplier_id,v_attempt,v_key,'prepared')
  returning id into v_attempt_id;

  update public.order_fulfillment set supplier_id=v_supplier_id,supplier_status='not_sent',
    dispatch_state='queued',dispatch_attempt_count=v_attempt,last_dispatch_at=now(),
    idempotency_key=v_key,refund_status='not_required',failure_reason=null,updated_at=now()
  where order_id=p_order_id;
  if v_order.status<>'awaiting_supplier' then
    update public.orders set status='awaiting_supplier' where id=p_order_id;
    insert into public.order_status_events(order_id,old_status,new_status,customer_message)
    values(p_order_id,v_order.status,'awaiting_supplier','تم تجهيز الطلب للإرسال إلى المورد.');
  end if;

  insert into private.baran_supplier_events(supplier_id,order_id,event_type,severity,message,details)
  values(v_supplier_id,p_order_id,'order_submit','info','تم تجهيز طلب المورد ولم يتم إرساله من قاعدة البيانات',
    jsonb_build_object('attempt_id',v_attempt_id,'attempt_number',v_attempt,'idempotency_key',v_key,
      'estimated_cost',v_estimated_cost,'balance',v_balance,'currency',v_balance_currency));

  return jsonb_build_object('success',true,'queued',true,'attempt_id',v_attempt_id,
    'attempt_number',v_attempt,'idempotency_key',v_key,'supplier_id',v_supplier_id,
    'supplier_name',v_supplier_name,'supplier_sku',v_sku,'estimated_cost',v_estimated_cost,
    'balance',v_balance,'balance_currency',v_balance_currency,
    'message','تم تجهيز الطلب والتحقق من الرصيد. يلزم موصل API خارجي لإرساله فعلياً.');
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_record_balance(p_supplier_id uuid, p_balance numeric, p_currency text, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_old_balance numeric;
  v_new_status text;
  v_name text;
begin
  if p_balance is null or p_balance < 0 or p_currency not in ('USD','SYP') then
    raise exception 'بيانات رصيد المورد غير صحيحة' using errcode='22023';
  end if;

  select * into v_config
    from private.baran_supplier_api_configs
   where supplier_id = p_supplier_id
   for update;
  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;

  select name into v_name from public.suppliers where id = p_supplier_id;

  select status, balance into v_old_status, v_old_balance
    from private.baran_supplier_balance_snapshots
   where supplier_id = p_supplier_id
   order by checked_at desc
   limit 1;

  v_new_status := case
    when v_config.low_balance_threshold > 0 and p_balance <= v_config.low_balance_threshold then 'low'
    else 'ok'
  end;

  insert into private.baran_supplier_balance_snapshots
    (supplier_id,balance,currency,threshold,status,details)
  values
    (p_supplier_id,p_balance,p_currency,v_config.low_balance_threshold,v_new_status,
     case when jsonb_typeof(coalesce(p_details,'{}'::jsonb))='object' then p_details else '{}'::jsonb end);

  update private.baran_supplier_api_configs
     set last_balance=p_balance,
         balance_currency=p_currency,
         last_balance_check_at=now(),
         last_error=case when v_new_status='low' then 'رصيد المورد أقل من الحد المحدد' else last_error end,
         updated_at=now()
   where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(supplier_id,event_type,severity,message,details)
  values(
    p_supplier_id,
    'balance_check',
    case when v_new_status='low' then 'warning' else 'info' end,
    case when v_new_status='low' then 'رصيد المورد منخفض' else 'تم تحديث رصيد المورد' end,
    jsonb_build_object('balance',p_balance,'currency',p_currency,'threshold',v_config.low_balance_threshold)
  );

  if v_old_balance is not null and p_balance > v_old_balance then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','supplier_balance_increased','تمت زيادة رصيد المورد',
      left(coalesce(v_name,'المورد') || ': ارتفع الرصيد من ' ||
        v_old_balance::text || ' ' || p_currency || ' إلى ' ||
        p_balance::text || ' ' || p_currency || ' (زيادة ' ||
        (p_balance-v_old_balance)::text || ' ' || p_currency || ').',500),
      'supplier',p_supplier_id
    from public.admin_users a;
  elsif v_new_status='low' and v_old_status is distinct from 'low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','انخفاض رصيد المورد',
      left(coalesce(v_name,'المورد') || ': الرصيد الحالي ' || p_balance::text || ' ' || p_currency ||
        '، وحد التنبيه ' || v_config.low_balance_threshold::text || ' ' || p_currency,500),
      'supplier',p_supplier_id
    from public.admin_users a;
  elsif v_new_status='ok' and v_old_status='low' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select a.user_id,'admin','admin_monitor','تحسن رصيد المورد',
      left(coalesce(v_name,'المورد') || ': عاد الرصيد إلى مستوى آمن (' || p_balance::text || ' ' || p_currency || ').',500),
      'supplier',p_supplier_id
    from public.admin_users a;
  end if;

  return jsonb_build_object(
    'success',true,'balance',p_balance,'currency',p_currency,
    'threshold',v_config.low_balance_threshold,'status',v_new_status,
    'balance_increased',v_old_balance is not null and p_balance > v_old_balance
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_record_balance_failure(p_supplier_id uuid, p_claim_token text, p_http_status integer, p_error_code text, p_retry_after_seconds integer, p_transport_failed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_retry integer := greatest(0,least(coalesce(p_retry_after_seconds,0),3600));
  v_code text := left(regexp_replace(coalesce(p_error_code,''),'[^A-Za-z0-9_.-]','','g'),80);
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_supplier_id is null or p_claim_token is null
     or (p_http_status is not null and (p_http_status<100 or p_http_status>599)) then
    raise exception 'Invalid HomsCard balance poll failure payload' using errcode='22023';
  end if;

  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;
  if v_config.balance_poll_claim_token is distinct from p_claim_token
     or v_config.balance_poll_lease_expires_at is null
     or v_config.balance_poll_lease_expires_at<=clock_timestamp() then
    return jsonb_build_object('recorded',false,'error','stale_or_expired_claim');
  end if;

  -- If polling was disabled while the HTTP request was in flight, release
  -- its still-valid claim without recording a supplier failure or touching
  -- checkout health. The success RPC independently rejects this same claim.
  if v_config.balance_poll_enabled is not true then
    update private.baran_supplier_api_configs
       set balance_poll_claim_token=null,
           balance_poll_lease_expires_at=null,
           updated_at=now()
     where supplier_id=p_supplier_id;
    return jsonb_build_object('recorded',false,'reason','poll_disabled_during_request');
  end if;

  -- Transport classification is diagnostic metadata only. It must not change
  -- the global connection_status used by checkout.
  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  ) values (
    p_supplier_id,'error',
    case when p_http_status=429 then 'warning' else 'error' end,
    'فشل فحص رصيد المورد آلياً؛ لم يتم اعتماد الرصيد القديم كتحديث جديد.',
    jsonb_build_object(
      'source','homscard_scheduled_profile_poll',
      'http_status',p_http_status,
      'error_code',nullif(v_code,''),
      'retry_after_seconds',v_retry,
      'transport_failed',coalesce(p_transport_failed,false)
    )
  );

  update private.baran_supplier_api_configs
     set balance_poll_retry_after_until=case
           when p_http_status=429 and v_retry>0 then clock_timestamp()+make_interval(secs=>v_retry)
           else null
         end,
         balance_poll_claim_token=null,
         balance_poll_lease_expires_at=null,
         updated_at=now()
   where supplier_id=p_supplier_id;

  return jsonb_build_object(
    'recorded',true,
    'retry_after_until',case when p_http_status=429 and v_retry>0
      then clock_timestamp()+make_interval(secs=>v_retry) else null end
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_supplier_record_health_check(p_supplier_id uuid, p_is_healthy boolean, p_http_status integer DEFAULT NULL::integer, p_error_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_config private.baran_supplier_api_configs%rowtype;
  v_old_status text;
  v_new_status text;
  v_message text;
begin
  select * into v_config
  from private.baran_supplier_api_configs
  where supplier_id=p_supplier_id
  for update;

  if not found then
    raise exception 'Supplier API configuration not found' using errcode='P0002';
  end if;

  v_old_status:=v_config.connection_status;
  v_new_status:=case
    when not v_config.integration_enabled then 'disabled'
    when p_is_healthy then 'ready'
    else 'offline'
  end;

  v_message:=case
    when p_is_healthy then 'استجاب API المورد للفحص الصحي'
    else 'تعذر الوصول إلى API المورد أو فشل الفحص'
  end;

  update private.baran_supplier_api_configs
     set connection_status=v_new_status,
         last_health_check_at=now(),
         last_error=case
           when p_is_healthy then null
           else left(coalesce(p_error_message,'فشل فحص الاتصال'),500)
         end,
         updated_at=now()
   where supplier_id=p_supplier_id;

  insert into private.baran_supplier_events(
    supplier_id,event_type,severity,message,details
  )
  values(
    p_supplier_id,'health_check',
    case when p_is_healthy then 'info' else 'error' end,
    v_message,
    jsonb_build_object(
      'http_status',p_http_status,
      'error',left(coalesce(p_error_message,''),300),
      'connection_status',v_new_status
    )
  );

  if v_new_status is distinct from v_old_status
     and v_new_status in ('offline','ready') then
    insert into public.baran_notifications(
      recipient_id,audience,kind,title,body,entity_type,entity_id
    )
    select
      a.user_id,'admin','admin_monitor',
      case when v_new_status='offline' then 'توقف اتصال المورد' else 'عودة اتصال المورد' end,
      left(
        (select name from public.suppliers where id=p_supplier_id)||': '||v_message,
        500
      ),
      'supplier',
      p_supplier_id
    from public.admin_users a;
  end if;

  return jsonb_build_object(
    'success',true,
    'connection_status',v_new_status,
    'previous_status',v_old_status
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_sync_completed_order_finance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_f public.order_fulfillment%rowtype;
  v_admin_id uuid;
  v_product_name text;
  v_product_category text;
  v_rate numeric;
  v_cost_usd numeric;
  v_cost_syp numeric;
  v_sale_usd numeric;
  v_sale_syp numeric;
  v_usd_scale integer;
BEGIN
  IF tg_op = 'UPDATE' AND old.status = 'completed' AND new.status <> 'completed' THEN
    RAISE EXCEPTION 'لا يمكن تغيير طلب مكتمل بعد ترحيله للحسابات المالية. يلزم إجراء تسوية مالية منفصلة.';
  END IF;

  IF new.status <> 'completed' THEN
    RETURN new;
  END IF;

  SELECT * INTO v_f FROM public.order_fulfillment
  WHERE order_id = new.id FOR UPDATE;

  IF NOT FOUND OR v_f.supplier_total_cost IS NULL
     OR v_f.supplier_cost_currency NOT IN ('USD','SYP')
     OR coalesce(v_f.supplier_cost_exchange_rate,0) <= 0 THEN
    RAISE EXCEPTION 'سجّل تكلفة المورد وعملة التكلفة وسعر الصرف قبل إكمال الطلب.';
  END IF;

  SELECT user_id INTO v_admin_id FROM public.admin_users
  ORDER BY created_at ASC NULLS LAST LIMIT 1;
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'تعذر تحديد حساب المدير لترحيل الحركة المالية.';
  END IF;

  SELECT p.name,p.category INTO v_product_name,v_product_category
  FROM public.products p WHERE p.product_code = new.product_code LIMIT 1;
  v_product_name := coalesce(v_product_name, new.product_code);
  v_usd_scale := CASE WHEN v_product_category='telecom' THEN 8 ELSE 2 END;

  v_rate := v_f.supplier_cost_exchange_rate;
  IF v_f.supplier_cost_currency = 'USD' THEN
    v_cost_usd := round(v_f.supplier_total_cost,v_usd_scale);
    v_cost_syp := round(v_f.supplier_total_cost * v_rate,2);
  ELSE
    v_cost_syp := round(v_f.supplier_total_cost,2);
    v_cost_usd := round(v_f.supplier_total_cost / v_rate,v_usd_scale);
  END IF;

  v_sale_usd := round(coalesce(new.total_price_usd,0),v_usd_scale);
  v_sale_syp := round(coalesce(new.total_price_syp,0),2);
  IF v_sale_usd <= 0 OR v_sale_syp <= 0 THEN
    RAISE EXCEPTION 'أسعار الطلب بالدولار والليرة غير مكتملة؛ لم يتم ترحيل الربح.';
  END IF;

  INSERT INTO public.admin_finance_entries(
    entry_type,title,product_name,quantity,unit_sale_price,unit_cost_price,
    amount,cost_amount,currency,created_by,order_id
  )
  VALUES
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_usd / new.quantity,8),round(v_cost_usd / new.quantity,8),
     v_sale_usd,v_cost_usd,'USD',v_admin_id,new.id),
    ('sale','بيع طلب مكتمل #' || left(new.id::text,8),v_product_name,new.quantity,
     round(v_sale_syp / new.quantity,8),round(v_cost_syp / new.quantity,8),
     v_sale_syp,v_cost_syp,'SYP',v_admin_id,new.id)
  ON CONFLICT (order_id,currency) WHERE order_id IS NOT NULL DO NOTHING;

  INSERT INTO public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  VALUES(v_admin_id,'order_finance_auto_post','order',new.id::text,
    jsonb_build_object('usd_sale',v_sale_usd,'usd_cost',v_cost_usd,
      'syp_sale',v_sale_syp,'syp_cost',v_cost_syp));

  RETURN new;
END;
$function$;
CREATE OR REPLACE FUNCTION public.baran_system_approve_verified_shamcash_deposit(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_request public.deposit_requests%rowtype;
  v_wallet public.wallets%rowtype;
  v_control record;
begin
  if p_request_id is null then
    raise exception 'Deposit request id is required' using errcode='22023';
  end if;

  select integration_enabled,auto_credit_enabled,environment
    into v_control
  from private.baran_payment_provider_controls
  where provider_key='sham_cash'
  for update;

  if not found or not coalesce(v_control.integration_enabled,false)
     or not coalesce(v_control.auto_credit_enabled,false)
     or coalesce(v_control.environment,'unconfigured') <> 'live' then
    raise exception 'ShamCash automatic credit is not enabled';
  end if;

  select * into v_request
  from public.deposit_requests
  where id=p_request_id
  for update;

  if not found then raise exception 'Deposit request not found'; end if;
  if v_request.payment_method <> 'sham_cash'
     or v_request.request_source <> 'customer' then
    raise exception 'Only customer ShamCash deposits can use system approval';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Deposit request already reviewed';
  end if;
  if v_request.user_id is null or v_request.amount <= 0
     or v_request.currency not in ('USD','SYP') then
    raise exception 'Invalid deposit request data';
  end if;

  if exists (
    select 1 from public.wallet_transactions wt
    where wt.deposit_request_id=p_request_id
      and wt.transaction_type='deposit'
  ) then
    raise exception 'Deposit wallet transaction already exists';
  end if;

  select * into v_wallet
  from public.wallets
  where user_id=v_request.user_id
  for update;

  if not found then raise exception 'Customer wallet not found'; end if;

  if v_request.currency='USD' then
    update public.wallets set balance_usd=balance_usd+v_request.amount
    where user_id=v_request.user_id;
  else
    update public.wallets set balance_syp=balance_syp+v_request.amount
    where user_id=v_request.user_id;
  end if;

  insert into public.wallet_transactions(
    user_id,amount,currency,transaction_type,description,deposit_request_id
  ) values (
    v_request.user_id,v_request.amount,v_request.currency,'deposit',
    'ShamCash verified automatic deposit '||p_request_id::text,p_request_id
  );

  insert into public.admin_finance_entries(
    entry_type,title,amount,cost_amount,currency,created_by,actor_type,deposit_request_id
  ) values (
    'deposit','حوالة شام كاش واردة — اعتماد آلي من النظام',
    round(v_request.amount,2),0,v_request.currency,null,'system',p_request_id
  )
  on conflict (deposit_request_id) where deposit_request_id is not null do nothing;

  update public.deposit_requests
  set status='approved',reviewed_at=now(),reviewer_id=null,reviewer_type='system'
  where id=p_request_id;

  insert into public.admin_audit_log(
    admin_id,actor_type,action,entity_type,entity_id,details
  ) values (
    null,'system','shamcash_auto_deposit_approved','deposit_request',p_request_id::text,
    jsonb_build_object(
      'customer_id',v_request.user_id,
      'amount',v_request.amount,
      'currency',v_request.currency,
      'transfer_reference',v_request.transfer_reference,
      'payment_method','sham_cash',
      'verification_source','ShamCash API GET /transactions',
      'actor','service_role'
    )
  );

  return jsonb_build_object(
    'ok',true,'request_id',p_request_id,'status','approved',
    'wallet_credited',true,'amount',v_request.amount,'currency',v_request.currency,
    'reviewer_type','system'
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_transfer_wallet(p_request_id uuid, p_recipient_id uuid, p_amount numeric, p_currency text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid(); sender_balance numeric; sender_name text;
 note_value text:=nullif(btrim(coalesce(p_note,'')),'');
 existing public.wallet_transfers%rowtype; transfer_row public.wallet_transfers%rowtype;
begin
 if actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if not public.baran_wallet_transfer_owner() then raise exception 'هذه الميزة مخصصة لصاحب المتجر فقط.' using errcode='42501'; end if;
 if p_request_id is null or p_recipient_id is null or p_recipient_id=actor then raise exception 'بيانات التحويل غير صحيحة.'; end if;
 if p_currency is null or p_currency not in ('USD','SYP') then raise exception 'العملة غير مدعومة.'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000000000 then raise exception 'أدخل مبلغاً صحيحاً.'; end if;
 if p_currency='USD' and p_amount<>round(p_amount,2) then raise exception 'مبلغ الدولار يجب ألا يتجاوز منزلتين عشريتين.'; end if;
 if p_currency='SYP' and p_amount<>trunc(p_amount) then raise exception 'مبلغ الليرة السورية يجب أن يكون عدداً صحيحاً.'; end if;
 if note_value is not null and char_length(note_value)>120 then raise exception 'الملاحظة طويلة جداً.'; end if;
 if not exists(select 1 from auth.users u where u.id=p_recipient_id and u.deleted_at is null) then raise exception 'حساب المستلم غير موجود.'; end if;
 insert into public.wallets(user_id,balance_usd,balance_syp)
 select wallet_user,0,0 from unnest(array[actor,p_recipient_id]) as wallet_user order by wallet_user on conflict(user_id) do nothing;
 perform 1 from public.wallets where user_id in(actor,p_recipient_id) order by user_id for update;
 select * into existing from public.wallet_transfers where id=p_request_id and sender_id=actor;
 if found then
  if existing.recipient_id<>p_recipient_id or existing.amount<>p_amount or existing.currency<>p_currency or coalesce(existing.note,'')<>coalesce(note_value,'') then
   raise exception 'رقم العملية مستخدم لعملية تحويل مختلفة.';
  end if;
  return jsonb_build_object('success',true,'transfer_id',existing.id,'amount',existing.amount,'currency',existing.currency,'duplicate',true);
 end if;
 select case when p_currency='USD' then balance_usd else balance_syp end into sender_balance from public.wallets where user_id=actor;
 if sender_balance is null then raise exception 'لم يتم العثور على محفظتك.'; end if;
 if sender_balance<p_amount then raise exception 'رصيد محفظتك غير كافٍ لإتمام التحويل.'; end if;
 if p_currency='USD' then
  update public.wallets set balance_usd=balance_usd-p_amount where user_id=actor;
  update public.wallets set balance_usd=balance_usd+p_amount where user_id=p_recipient_id;
 else
  update public.wallets set balance_syp=balance_syp-p_amount where user_id=actor;
  update public.wallets set balance_syp=balance_syp+p_amount where user_id=p_recipient_id;
 end if;
 select coalesce(nullif(btrim(p.full_name),''),split_part(u.email,'@',1)) into sender_name
 from auth.users u left join public.profiles p on p.id=u.id where u.id=actor;
 insert into public.wallet_transfers(id,sender_id,recipient_id,amount,currency,note)
 values(p_request_id,actor,p_recipient_id,p_amount,p_currency,note_value) returning * into transfer_row;
 insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
 values(actor,p_amount,p_currency,'transfer_sent','تحويل صادر من إدارة Baran Game · مرجع '||left(p_request_id::text,8)),
 (p_recipient_id,p_amount,p_currency,'transfer_received','حوالة واردة من إدارة Baran Game · مرجع '||left(p_request_id::text,8));
 insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
 values(p_recipient_id,'customer','wallet_transfer','وصلتك حوالة من إدارة Baran Game',
 'أضافت إدارة Baran Game إلى محفظتك مبلغ '||
 case when p_currency='USD' then to_char(p_amount,'FM999999999999990.00')||' $' else to_char(p_amount,'FM999999999999990')||' ل.س' end||
 case when note_value is not null then ' · '||note_value else '' end,'wallet_transfer',p_request_id);
 insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
 values(actor,'wallet_transfer','wallet_transfer',p_request_id::text,
 jsonb_build_object('recipient_id',p_recipient_id,'amount',p_amount,'currency',p_currency,'note',note_value));
 return jsonb_build_object('success',true,'transfer_id',transfer_row.id,'amount',transfer_row.amount,'currency',transfer_row.currency,'duplicate',false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_verify_fx_cron_secret(p_secret text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p_secret is not null and length(p_secret)>=64 and exists(select 1 from vault.decrypted_secrets where name='baran_fx_cron_secret' and decrypted_secret=p_secret);
$function$;
CREATE OR REPLACE FUNCTION public.baran_verify_homscard_balance_signature(p_timestamp text, p_body text, p_signature text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_secret text;
  v_epoch bigint;
  v_expected bytea;
  v_actual bytea;
  v_diff integer := 0;
  v_consumed boolean := false;
  v_replay_hash bytea;
  v_i integer;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;

  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is distinct from '{"source": "cron"}'
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name='baran_homscard_balance_poll_hmac'
  limit 1;

  if v_secret is null or length(v_secret)<32 then
    return false;
  end if;

  v_expected := extensions.hmac(
    convert_to(
      p_timestamp || chr(10) || 'POST' || chr(10) ||
      '/functions/v1/baran-homscard-balance-poll' || chr(10) || p_body,
      'UTF8'
    ),
    convert_to(v_secret,'UTF8'),
    'sha256'
  );
  v_actual := decode(lower(p_signature),'hex');

  -- Compare all 32 bytes; do not return on the first mismatch.
  for v_i in 0..31 loop
    v_diff := v_diff | (get_byte(v_expected,v_i) # get_byte(v_actual,v_i));
  end loop;
  if v_diff<>0 then
    return false;
  end if;

  v_replay_hash := extensions.digest(
    convert_to(p_timestamp || chr(10) || p_body || chr(10) || lower(p_signature),'UTF8'),
    'sha256'
  );

  delete from private.baran_homscard_balance_poll_replays
  where expires_at<=clock_timestamp();

  insert into private.baran_homscard_balance_poll_replays(request_hash,expires_at)
  values(v_replay_hash,clock_timestamp()+interval '10 minutes')
  on conflict(request_hash) do nothing
  returning true into v_consumed;

  return coalesce(v_consumed,false);
exception
  when others then
    -- Fail closed on Vault, replay-ledger, or cryptographic errors.
    raise warning 'HomsCard balance signature verification failed closed';
    return false;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_verify_homscard_catalog_signature(p_timestamp text, p_body text, p_signature text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
  v_secret text;
  v_epoch bigint;
  v_expected text;
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is null or length(p_body) > 2000
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;
  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;
  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'baran_homscard_reconcile_hmac'
  limit 1;
  if v_secret is null or length(v_secret) < 32 then
    return false;
  end if;
  v_expected := encode(
    extensions.hmac(
      convert_to(
        p_timestamp || chr(10) || 'POST' || chr(10) ||
        '/functions/v1/baran-homscard-catalog-sync' || chr(10) || p_body,
        'UTF8'
      ),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
  return lower(v_expected) = lower(p_signature);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_verify_homscard_reconcile_signature(p_timestamp text, p_body text, p_signature text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_role text := coalesce(auth.jwt()->>'role','');
  v_secret text;
  v_epoch bigint;
  v_expected text;
begin
  if v_role <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if p_timestamp is null or p_timestamp !~ '^[0-9]{10}$'
     or p_body is null or length(p_body) > 2000
     or p_signature is null or p_signature !~ '^[0-9a-fA-F]{64}$' then
    return false;
  end if;

  v_epoch := p_timestamp::bigint;
  if abs(extract(epoch from clock_timestamp())::bigint - v_epoch) > 300 then
    return false;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'baran_homscard_reconcile_hmac'
  limit 1;

  if v_secret is null or length(v_secret) < 32 then
    return false;
  end if;

  v_expected := encode(
    extensions.hmac(
      convert_to(
        p_timestamp || chr(10) || 'POST' || chr(10) ||
        '/functions/v1/baran-homscard-reconcile' || chr(10) || p_body,
        'UTF8'
      ),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
  return lower(v_expected) = lower(p_signature);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baran_verify_syrimarket_cron_secret(p_secret text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_secret is not null
    and length(p_secret) >= 64
    and exists (
      select 1
      from vault.decrypted_secrets
      where name = 'baran_syrimarket_cron_secret'
        and decrypted_secret = p_secret
    );
$function$;
CREATE OR REPLACE FUNCTION public.baran_wallet_transfer_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select auth.uid() = '7c6f69ed-7786-43ce-b340-78c4c1f9a4d7'::uuid $function$;
CREATE OR REPLACE FUNCTION public.baro_award_manual_order_loyalty_points()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_sale_usd numeric(18,4); v_profit_usd numeric(18,4); v_lifetime bigint:=0;
 v_multiplier numeric(6,3):=1.000; v_points bigint; v_tx_id uuid;
begin
 if new.status is distinct from 'completed' or new.payment_status is distinct from 'verified'
   or coalesce(new.supplier_cost_usd,0)<=0 then return new; end if;
 if coalesce(new.customer_price_usd,0)>0 then v_sale_usd:=round(new.customer_price_usd,4);
 elsif coalesce(new.customer_price_syp,0)>0 and coalesce(new.payment_exchange_rate_snapshot,0)>0
 then v_sale_usd:=round(new.customer_price_syp/new.payment_exchange_rate_snapshot,4);
 else return new; end if;
 v_profit_usd:=round(v_sale_usd-new.supplier_cost_usd,4);
 if v_sale_usd<=0 or v_profit_usd<=0 then return new; end if;
 select coalesce(cl.lifetime_earned,0) into v_lifetime from public.customer_loyalty cl where cl.user_id=new.user_id;
 v_multiplier:=case when coalesce(v_lifetime,0)>=15000 then 2.000
   when coalesce(v_lifetime,0)>=5000 then 1.500 when coalesce(v_lifetime,0)>=1000 then 1.250 else 1.000 end;
 -- 1,000 points = $1; base 10 points per eligible USD; Bronze cap 5% of realized gross profit; VIP multipliers raise the cap up to 10% for Platinum.
 v_points:=floor(least(floor(v_sale_usd*10),floor(v_profit_usd*50))*v_multiplier)::bigint;
 if v_points<1 then return new; end if;
 insert into public.loyalty_transactions(user_id,points,transaction_type,description,manual_order_id)
 values(new.user_id,v_points,'earn','مكافأة BARAN CLUB عن طلب BARO المكتمل #'||left(new.id::text,8),new.id)
 on conflict(manual_order_id) where manual_order_id is not null and transaction_type='earn' do nothing returning id into v_tx_id;
 if v_tx_id is not null then
  insert into public.customer_loyalty(user_id,points_balance,lifetime_earned,updated_at)
  values(new.user_id,v_points,v_points,now())
  on conflict(user_id) do update set points_balance=public.customer_loyalty.points_balance+excluded.points_balance,
   lifetime_earned=public.customer_loyalty.lifetime_earned+excluded.lifetime_earned,updated_at=now();
 end if;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_coupon_completion_margin_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_gross_sale_usd numeric;
  v_actual_profit_usd numeric;
  v_allowed_discount_usd numeric;
begin
  if tg_op='UPDATE' and new.status='completed'
     and old.status is distinct from new.status
     and new.coupon_id is not null then
    if new.customer_price_usd is not null then
      v_gross_sale_usd:=new.customer_price_usd+coalesce(new.coupon_discount_usd,0);
    elsif new.customer_price_syp is not null
       and coalesce(new.payment_exchange_rate_snapshot,0)>0 then
      v_gross_sale_usd:=new.customer_price_syp/new.payment_exchange_rate_snapshot
        +coalesce(new.coupon_discount_usd,0);
    else
      raise exception using errcode='55000',
        message='تعذر التحقق من سعر البيع النهائي وسعر الصرف لهذا الطلب؛ أوقفنا الإكمال لحماية الربح.';
    end if;

    if new.supplier_cost_usd is null or new.supplier_cost_usd<=0
       or new.supplier_cost_usd>=v_gross_sale_usd then
      raise exception using errcode='55000',
        message='لا يمكن إكمال طلب القسيمة لأن تكلفة المورد الفعلية غير مؤكدة أو ستسبب خسارة.';
    end if;

    v_actual_profit_usd:=v_gross_sale_usd-new.supplier_cost_usd;
    v_allowed_discount_usd:=floor(v_actual_profit_usd*0.90*100)/100;
    if coalesce(new.coupon_discount_usd,0)>v_allowed_discount_usd then
      raise exception using errcode='55000',
        message='تغيرت تكلفة المورد وأصبح الخصم أعلى من الحد الآمن. أوقفنا الإكمال لمراجعة الطلب.';
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_add_supplier_event_atomic(p_admin_id uuid, p_supplier_id uuid, p_order_id uuid, p_event_type text, p_rating smallint, p_details text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.baro_manual_supplier_events%rowtype;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'suppliers') then
    raise exception using errcode='42501',message='BARO supplier permission required';
  end if;
  if p_supplier_id is null or p_event_type not in ('delay','issue','rating','note')
     or (p_event_type='rating' and (p_rating is null or p_rating<1 or p_rating>5))
     or char_length(coalesce(p_details,''))>1000 then
    raise exception using errcode='22023',message='بيانات سجل المورد غير صحيحة.';
  end if;
  insert into public.baro_manual_supplier_events(supplier_id,order_id,event_type,rating,details,created_by)
  values(p_supplier_id,p_order_id,p_event_type,p_rating,coalesce(p_details,''),p_admin_id)
  returning * into v_row;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_supplier_event_created','baro_manual_supplier_event',v_row.id::text,
    jsonb_build_object('supplier_id',p_supplier_id,'event_type',p_event_type));
  return jsonb_build_object('event',to_jsonb(v_row));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_capture_payment_fx()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rate numeric;
begin
  if new.payment_status='verified' and old.payment_status is distinct from new.payment_status then
    if coalesce(new.customer_price_syp,0)>0 then
      select usd_syp_rate into v_rate from public.baro_manual_settings where id='main';
      if coalesce(v_rate,0)<=0 then
        raise exception using errcode='22023',message='لا يمكن تأكيد دفع بالليرة قبل تحديد سعر الصرف في إعدادات BARO.';
      end if;
      new.payment_exchange_rate_snapshot:=v_rate;
    elsif coalesce(new.customer_price_usd,0)>0 then
      new.payment_exchange_rate_snapshot:=1;
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_capture_price_history()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid;
begin
  if old.sale_price_usd is distinct from new.sale_price_usd
     or old.sale_price_syp is distinct from new.sale_price_syp
     or old.supplier_cost_usd is distinct from new.supplier_cost_usd
     or old.supplier_id is distinct from new.supplier_id then
    v_actor:=nullif(current_setting('app.baro_actor_id',true),'')::uuid;
    insert into public.baro_manual_product_price_history(product_code,changed_by,previous_values,new_values)
    values(
      new.product_code,v_actor,
      jsonb_build_object('sale_price_usd',old.sale_price_usd,'sale_price_syp',old.sale_price_syp,'supplier_cost_usd',old.supplier_cost_usd,'supplier_id',old.supplier_id),
      jsonb_build_object('sale_price_usd',new.sale_price_usd,'sale_price_syp',new.sale_price_syp,'supplier_cost_usd',new.supplier_cost_usd,'supplier_id',new.supplier_id)
    );
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_backup_snapshot()
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  insert into public.baro_manual_backup_snapshots(snapshot_json,row_counts)
  values(
    jsonb_build_object(
      'settings',(select to_jsonb(s) from public.baro_manual_settings s where s.id='main'),
      'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.product_code) from public.leo_manual_products p),'[]'::jsonb),
      'orders',coalesce((select jsonb_agg(to_jsonb(o) order by o.created_at) from public.leo_manual_orders o),'[]'::jsonb),
      'order_events',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at) from public.leo_manual_order_events e),'[]'::jsonb),
      'suppliers',coalesce((select jsonb_agg(to_jsonb(s) order by s.name) from public.baro_manual_suppliers s),'[]'::jsonb),
      'supplier_products',coalesce((select jsonb_agg(to_jsonb(sp) order by sp.product_code) from public.baro_manual_supplier_products sp),'[]'::jsonb),
      'supplier_events',coalesce((select jsonb_agg(to_jsonb(se) order by se.created_at) from public.baro_manual_supplier_events se),'[]'::jsonb),
      'finance_entries',coalesce((select jsonb_agg(to_jsonb(f) order by f.created_at) from public.baro_manual_finance_entries f),'[]'::jsonb),
      'price_history',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at) from public.baro_manual_product_price_history h),'[]'::jsonb),
      'staff_permissions',coalesce((select jsonb_agg(to_jsonb(r) order by r.user_id) from public.baro_staff_permissions r),'[]'::jsonb)
    ),
    jsonb_build_object(
      'products',(select count(*) from public.leo_manual_products),
      'orders',(select count(*) from public.leo_manual_orders),
      'finance_entries',(select count(*) from public.baro_manual_finance_entries),
      'suppliers',(select count(*) from public.baro_manual_suppliers)
    )
  ) returning id into v_id;
  delete from public.baro_manual_backup_snapshots where created_at<now()-interval '60 days';
  return v_id;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text, p_idempotency_key uuid, p_player_id_confirmed boolean, p_wallet_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.leo_manual_orders%rowtype;
  v_product public.leo_manual_products%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_enabled boolean;
  v_rate numeric;
  v_price numeric;
  v_player text:=pg_catalog.btrim(coalesce(p_player_id,''));
  v_note text:=pg_catalog.btrim(coalesce(p_customer_note,''));
  v_now timestamptz:=pg_catalog.now();
  v_hold_tx uuid;
begin
  if p_user_id is null or p_idempotency_key is null or p_player_id_confirmed is not true
     or p_wallet_currency is null or p_wallet_currency not in ('USD','SYP')
     or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80
     or v_player ~ '[[:cntrl:]]' or pg_catalog.length(v_note)>500
     or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
    raise exception using errcode='22023',message='بيانات الطلب أو عملة المحفظة غير صحيحة.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select * into v_existing from public.leo_manual_orders
    where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.product_code is distinct from p_product_code
       or v_existing.player_id is distinct from v_player
       or v_existing.quantity is distinct from p_quantity
       or v_existing.customer_note is distinct from v_note
       or v_existing.payment_method is distinct from ('wallet_'||pg_catalog.lower(p_wallet_currency)) then
      raise exception using errcode='22023',message='رقم محاولة الطلب مستخدم مع بيانات مختلفة.';
    end if;
    return pg_catalog.jsonb_build_object('success',true,'replayed',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_status',v_existing.payment_status,'wallet_changed',true,
      'wallet_settlement',(select h.status from public.baro_manual_wallet_holds h where h.order_id=v_existing.id));
  end if;

  -- Serialize identical player/package submissions before checking active orders.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_user_id::text || ':' || p_product_code || ':' || pg_catalog.lower(pg_catalog.btrim(v_player)), 0
  ));

  -- Prevent a second active order for the same customer, Free Fire package and player ID.
  if exists (
    select 1 from public.leo_manual_orders active_order
    where active_order.user_id=p_user_id
      and active_order.product_code=p_product_code
      and pg_catalog.lower(pg_catalog.btrim(active_order.player_id))=pg_catalog.lower(v_player)
      and active_order.status not in ('completed','failed','cancelled')
      and exists (select 1 from public.leo_manual_products product
        where product.product_code=p_product_code and product.category_id='freefire')
  ) then
    raise exception using errcode='23505',
      message='لديك طلب مفتوح لنفس باقة Free Fire ومعرّف اللاعب. انتظر اكتماله أو إلغاءه قبل تكرار الطلب.';
  end if;

  select enabled,usd_syp_rate into v_enabled,v_rate
    from public.baro_manual_settings where id='main' for share;
  if coalesce(v_enabled,false) is not true then
    raise exception using errcode='55000',message='استقبال طلبات BARO متوقف حالياً من الإدارة.';
  end if;
  select * into v_product from public.leo_manual_products
    where product_code=p_product_code for share;
  if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
    raise exception using errcode='55000',message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
  end if;
  v_price:=case when p_wallet_currency='USD' then v_product.sale_price_usd else v_product.sale_price_syp end;
  if coalesce(v_price,0)<=0 then
    raise exception using errcode='22023',message='سعر المنتج غير متاح بعملة المحفظة المختارة.';
  end if;
  if p_wallet_currency='USD' and v_price<>round(v_price,2) then
    raise exception using errcode='22023',message='سعر الدولار يجب ألا يتجاوز منزلتين عشريتين.';
  end if;
  if p_wallet_currency='SYP' and (v_price<>trunc(v_price) or coalesce(v_rate,0)<=0) then
    raise exception using errcode='22023',message='سعر الليرة أو سعر الصرف غير صالح.';
  end if;
  if v_product.category_id='jawaker' and v_product.group_id='tokens' then
    if p_quantity<10000 or p_quantity>1000000 then
      raise exception using errcode='22023',message='كمية جواكر يجب أن تكون بين 10,000 و1,000,000.';
    end if;
  elsif p_quantity<>1 then
    raise exception using errcode='22023',message='هذا المنتج لا يقبل كمية متغيرة.';
  end if;
  if (select count(*) from public.leo_manual_orders
      where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
    raise exception using errcode='54000',message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
  end if;

  insert into public.wallets(user_id,balance_usd,balance_syp)
    values(p_user_id,0,0) on conflict(user_id) do nothing;
  select * into v_wallet from public.wallets where user_id=p_user_id for update;
  if (p_wallet_currency='USD' and v_wallet.balance_usd<v_price)
     or (p_wallet_currency='SYP' and v_wallet.balance_syp<v_price) then
    raise exception using errcode='22023',message='رصيد محفظتك غير كافٍ لإتمام هذا الطلب.';
  end if;

  insert into public.leo_manual_orders(
    user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,
    displayed_price_usd_snapshot,displayed_price_syp_snapshot,displayed_price_captured_at,
    displayed_exchange_rate_snapshot,payment_exchange_rate_snapshot,
    supplier_id_snapshot,supplier_cost_usd_snapshot,customer_price_usd,customer_price_syp,
    status,payment_status,payment_method,idempotency_key
  ) values (
    p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,
    v_product.sale_price_usd,v_product.sale_price_syp,v_now,v_rate,
    case when p_wallet_currency='USD' then 1 else v_rate end,
    v_product.supplier_id,v_product.supplier_cost_usd,
    case when p_wallet_currency='USD' then v_price else null end,
    case when p_wallet_currency='SYP' then v_price else null end,
    'paid','verified','wallet_'||pg_catalog.lower(p_wallet_currency),p_idempotency_key
  ) returning * into v_order;

  if p_wallet_currency='USD' then
    update public.wallets set balance_usd=balance_usd-v_price where user_id=p_user_id;
  else
    update public.wallets set balance_syp=balance_syp-v_price where user_id=p_user_id;
  end if;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values(p_user_id,-v_price,p_wallet_currency,'baro_manual_order_hold',
    'حجز قيمة طلب BARO #'||pg_catalog.left(v_order.id::text,8))
  returning id into v_hold_tx;

  insert into public.baro_manual_wallet_holds(
    order_id,user_id,amount,currency,exchange_rate_snapshot,hold_transaction_id
  ) values(v_order.id,p_user_id,v_price,p_wallet_currency,
    case when p_wallet_currency='USD' then 1 else v_rate end,v_hold_tx);

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(v_order.id,p_user_id,'customer_order_wallet_reserved',pg_catalog.jsonb_build_object(
    'amount',v_price,'currency',p_wallet_currency,'player_id_confirmed',true,
    'wallet_transaction_id',v_hold_tx,'reserved_at',v_now));

  return pg_catalog.jsonb_build_object('success',true,'replayed',false,'order_id',v_order.id,
    'status',v_order.status,'payment_status',v_order.payment_status,'wallet_changed',true,
    'wallet_settlement','reserved','reserved_amount',v_price,'currency',p_wallet_currency);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order_intake(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text, p_idempotency_key uuid, p_player_id_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.leo_manual_orders%rowtype;
  v_product public.leo_manual_products%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_enabled boolean;
  v_rate numeric;
  v_player text := pg_catalog.btrim(coalesce(p_player_id,''));
  v_note text := pg_catalog.btrim(coalesce(p_customer_note,''));
  v_now timestamptz := pg_catalog.now();
begin
  if p_user_id is null or p_idempotency_key is null or p_player_id_confirmed is not true
     or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80
     or v_player ~ '[[:cntrl:]]' or pg_catalog.length(v_note)>500
     or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
    raise exception using errcode='22023', message='بيانات الطلب اليدوي غير صحيحة.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));

  select * into v_existing
  from public.leo_manual_orders
  where user_id=p_user_id and idempotency_key=p_idempotency_key;

  if found then
    if v_existing.product_code is distinct from p_product_code
       or v_existing.player_id is distinct from v_player
       or v_existing.quantity is distinct from p_quantity
       or v_existing.customer_note is distinct from v_note then
      raise exception using errcode='22023', message='رقم محاولة الطلب مستخدم مع بيانات مختلفة.';
    end if;
    return pg_catalog.jsonb_build_object(
      'success',true,'replayed',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_status',v_existing.payment_status,
      'wallet_changed',false,'finance_posted',false
    );
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_user_id::text || ':' || p_product_code || ':' || pg_catalog.lower(v_player),0
  ));

  if exists (
    select 1 from public.leo_manual_orders o
    where o.user_id=p_user_id and o.product_code=p_product_code
      and pg_catalog.lower(pg_catalog.btrim(o.player_id))=pg_catalog.lower(v_player)
      and o.status not in ('completed','failed','cancelled')
  ) then
    raise exception using errcode='23505',
      message='لديك طلب مفتوح لنفس المنتج ومعرّف اللاعب. انتظر معالجته أو إلغاءه قبل التكرار.';
  end if;

  select enabled,usd_syp_rate into v_enabled,v_rate
  from public.baro_manual_settings where id='main' for share;
  if coalesce(v_enabled,false) is not true then
    raise exception using errcode='55000', message='استقبال طلبات BARO اليدوية متوقف حالياً.';
  end if;

  select * into v_product
  from public.leo_manual_products
  where product_code=p_product_code for share;

  if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
    raise exception using errcode='55000', message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
  end if;

  if coalesce(v_product.sale_price_usd,0)<=0
     or coalesce(v_product.sale_price_syp,0)<=0 then
    raise exception using errcode='22023', message='سعر المنتج غير مكتمل. تواصل مع الإدارة.';
  end if;

  if (select count(*) from public.leo_manual_orders
      where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
    raise exception using errcode='54000', message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
  end if;

  insert into public.leo_manual_orders(
    user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,
    displayed_price_usd_snapshot,displayed_price_syp_snapshot,displayed_price_captured_at,
    displayed_exchange_rate_snapshot,status,payment_status,payment_method,idempotency_key
  ) values (
    p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,
    v_product.sale_price_usd,v_product.sale_price_syp,v_now,v_rate,
    'pending','awaiting_quote','manual_payment',p_idempotency_key
  ) returning * into v_order;

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(v_order.id,p_user_id,'customer_manual_payment_order_created',pg_catalog.jsonb_build_object(
    'product_code',p_product_code,'quantity',p_quantity,
    'wallet_changed',false,'finance_posted',false,'created_at',v_now
  ));

  return pg_catalog.jsonb_build_object(
    'success',true,'replayed',false,'order_id',v_order.id,
    'status',v_order.status,'payment_status',v_order.payment_status,
    'wallet_changed',false,'finance_posted',false
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order_on_completion(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text, p_idempotency_key uuid, p_player_id_confirmed boolean, p_wallet_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.leo_manual_orders%rowtype;
  v_product public.leo_manual_products%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_enabled boolean;
  v_rate numeric;
  v_price numeric;
  v_player text:=pg_catalog.btrim(coalesce(p_player_id,''));
  v_note text:=pg_catalog.btrim(coalesce(p_customer_note,''));
  v_now timestamptz:=pg_catalog.now();
  v_hold_tx uuid;
begin
  if p_user_id is null or p_idempotency_key is null or p_player_id_confirmed is not true
     or p_wallet_currency is null or p_wallet_currency not in ('USD','SYP')
     or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80
     or v_player ~ '[[:cntrl:]]' or pg_catalog.length(v_note)>500
     or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
    raise exception using errcode='22023',message='بيانات الطلب أو عملة المحفظة غير صحيحة.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select * into v_existing from public.leo_manual_orders
    where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.product_code is distinct from p_product_code
       or v_existing.player_id is distinct from v_player
       or v_existing.quantity is distinct from p_quantity
       or v_existing.customer_note is distinct from v_note
       or v_existing.payment_method is distinct from ('wallet_'||pg_catalog.lower(p_wallet_currency)) then
      raise exception using errcode='22023',message='رقم محاولة الطلب مستخدم مع بيانات مختلفة.';
    end if;
    return pg_catalog.jsonb_build_object('success',true,'replayed',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_status',v_existing.payment_status,'wallet_changed',true,
      'wallet_settlement',(select h.status from public.baro_manual_wallet_holds h where h.order_id=v_existing.id));
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_user_id::text || ':' || p_product_code || ':' || pg_catalog.lower(pg_catalog.btrim(v_player)), 0
  ));

  if exists (
    select 1 from public.leo_manual_orders active_order
    where active_order.user_id=p_user_id
      and active_order.product_code=p_product_code
      and pg_catalog.lower(pg_catalog.btrim(active_order.player_id))=pg_catalog.lower(v_player)
      and active_order.status not in ('completed','failed','cancelled')
      and exists (select 1 from public.leo_manual_products product
        where product.product_code=p_product_code and product.category_id='freefire')
  ) then
    raise exception using errcode='23505',
      message='لديك طلب مفتوح لنفس باقة Free Fire ومعرّف اللاعب. انتظر اكتماله أو إلغاءه قبل تكرار الطلب.';
  end if;

  select enabled,usd_syp_rate into v_enabled,v_rate
    from public.baro_manual_settings where id='main' for share;
  if coalesce(v_enabled,false) is not true then
    raise exception using errcode='55000',message='استقبال طلبات BARO متوقف حالياً من الإدارة.';
  end if;
  select * into v_product from public.leo_manual_products
    where product_code=p_product_code for share;
  if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
    raise exception using errcode='55000',message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
  end if;
  v_price:=case when p_wallet_currency='USD' then v_product.sale_price_usd else v_product.sale_price_syp end;
  if coalesce(v_price,0)<=0 then
    raise exception using errcode='22023',message='سعر المنتج غير متاح بعملة المحفظة المختارة.';
  end if;
  if p_wallet_currency='USD' and v_price<>round(v_price,2) then
    raise exception using errcode='22023',message='سعر الدولار يجب ألا يتجاوز منزلتين عشريتين.';
  end if;
  if p_wallet_currency='SYP' and (v_price<>trunc(v_price) or coalesce(v_rate,0)<=0) then
    raise exception using errcode='22023',message='سعر الليرة أو سعر الصرف غير صالح.';
  end if;
  if v_product.category_id='jawaker' and v_product.group_id='tokens' then
    if p_quantity<10000 or p_quantity>1000000 then
      raise exception using errcode='22023',message='كمية جواكر يجب أن تكون بين 10,000 و1,000,000.';
    end if;
  elsif p_quantity<>1 then
    raise exception using errcode='22023',message='هذا المنتج لا يقبل كمية متغيرة.';
  end if;
  if (select count(*) from public.leo_manual_orders
      where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
    raise exception using errcode='54000',message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
  end if;

  insert into public.wallets(user_id,balance_usd,balance_syp)
    values(p_user_id,0,0) on conflict(user_id) do nothing;
  select * into v_wallet from public.wallets where user_id=p_user_id for update;
  if (p_wallet_currency='USD' and v_wallet.balance_usd<v_price)
     or (p_wallet_currency='SYP' and v_wallet.balance_syp<v_price) then
    raise exception using errcode='22023',message='رصيد محفظتك غير كافٍ لإتمام هذا الطلب.';
  end if;

  insert into public.leo_manual_orders(
    user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,
    displayed_price_usd_snapshot,displayed_price_syp_snapshot,displayed_price_captured_at,
    displayed_exchange_rate_snapshot,payment_exchange_rate_snapshot,
    supplier_id_snapshot,supplier_cost_usd_snapshot,customer_price_usd,customer_price_syp,
    status,payment_status,payment_method,idempotency_key
  ) values (
    p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,
    v_product.sale_price_usd,v_product.sale_price_syp,v_now,v_rate,
    case when p_wallet_currency='USD' then 1 else v_rate end,
    v_product.supplier_id,v_product.supplier_cost_usd,
    case when p_wallet_currency='USD' then v_price else null end,
    case when p_wallet_currency='SYP' then v_price else null end,
    'paid','verified','wallet_'||pg_catalog.lower(p_wallet_currency),p_idempotency_key
  ) returning * into v_order;

  if p_wallet_currency='USD' then
    update public.wallets set balance_usd=balance_usd-v_price where user_id=p_user_id;
  else
    update public.wallets set balance_syp=balance_syp-v_price where user_id=p_user_id;
  end if;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values(p_user_id,-v_price,p_wallet_currency,'baro_manual_order_hold',
    'حجز قيمة طلب BARO #'||pg_catalog.left(v_order.id::text,8))
  returning id into v_hold_tx;

  insert into public.baro_manual_wallet_holds(
    order_id,user_id,amount,currency,exchange_rate_snapshot,hold_transaction_id
  ) values(v_order.id,p_user_id,v_price,p_wallet_currency,
    case when p_wallet_currency='USD' then 1 else v_rate end,v_hold_tx);

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(v_order.id,p_user_id,'customer_order_wallet_reserved',pg_catalog.jsonb_build_object(
    'amount',v_price,'currency',p_wallet_currency,'player_id_confirmed',true,
    'wallet_transaction_id',v_hold_tx,'reserved_at',v_now));

  return pg_catalog.jsonb_build_object('success',true,'replayed',false,'order_id',v_order.id,
    'status',v_order.status,'payment_status',v_order.payment_status,'wallet_changed',true,
    'wallet_settlement','reserved','reserved_amount',v_price,'currency',p_wallet_currency);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order_with_coupon(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text, p_idempotency_key uuid, p_player_id_confirmed boolean, p_wallet_currency text, p_coupon_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.leo_manual_orders%rowtype;
  v_product public.leo_manual_products%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_enabled boolean;
  v_rate numeric;
  v_price numeric;
  v_player text:=pg_catalog.btrim(coalesce(p_player_id,''));
  v_note text:=pg_catalog.btrim(coalesce(p_customer_note,''));
  v_now timestamptz:=pg_catalog.now();
  v_hold_tx uuid;
  v_coupon public.loyalty_coupons%rowtype;
  v_coupon_id uuid;
  v_coupon_code text:=pg_catalog.upper(pg_catalog.btrim(coalesce(p_coupon_code,'')));
  v_discount_usd numeric:=0;
  v_discount_amount numeric:=0;
  v_profit_usd numeric;
  v_discount_limit numeric;
begin
  if p_user_id is null or p_idempotency_key is null or p_player_id_confirmed is not true
     or p_wallet_currency is null or p_wallet_currency not in ('USD','SYP')
     or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80
     or v_player ~ '[[:cntrl:]]' or pg_catalog.length(v_note)>500
     or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
    raise exception using errcode='22023',message='بيانات الطلب أو عملة المحفظة غير صحيحة.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text,0));
  select * into v_existing from public.leo_manual_orders
    where user_id=p_user_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.product_code is distinct from p_product_code
       or v_existing.player_id is distinct from v_player
       or v_existing.quantity is distinct from p_quantity
       or v_existing.customer_note is distinct from v_note
       or v_existing.payment_method is distinct from ('wallet_'||pg_catalog.lower(p_wallet_currency)) then
      raise exception using errcode='22023',message='رقم محاولة الطلب مستخدم مع بيانات مختلفة.';
    end if;
    if v_coupon_code<>'' then
      select id into v_coupon_id from public.loyalty_coupons
       where user_id=p_user_id and upper(code)=v_coupon_code and status in ('reserved','redeemed')
         and redeemed_order_id=v_existing.id and redeemed_order_type='baro_manual';
      if v_coupon_id is null or v_existing.coupon_id is distinct from v_coupon_id then
        raise exception using errcode='22023',message='رمز القسيمة لا يطابق محاولة الطلب السابقة.';
      end if;
    elsif v_existing.coupon_id is not null then
      raise exception using errcode='22023',message='محاولة الطلب السابقة مرتبطة بقسيمة؛ أعد إرسال نفس الرمز.';
    end if;
    return pg_catalog.jsonb_build_object('success',true,'replayed',true,'order_id',v_existing.id,
      'status',v_existing.status,'payment_status',v_existing.payment_status,'wallet_changed',true,
      'coupon_discount_usd',coalesce(v_existing.coupon_discount_usd,0),
      'wallet_settlement',(select h.status from public.baro_manual_wallet_holds h where h.order_id=v_existing.id));
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_user_id::text || ':' || p_product_code || ':' || pg_catalog.lower(pg_catalog.btrim(v_player)), 0
  ));

  if exists (
    select 1 from public.leo_manual_orders active_order
    where active_order.user_id=p_user_id
      and active_order.product_code=p_product_code
      and pg_catalog.lower(pg_catalog.btrim(active_order.player_id))=pg_catalog.lower(v_player)
      and active_order.status not in ('completed','failed','cancelled')
      and exists (select 1 from public.leo_manual_products product
        where product.product_code=p_product_code and product.category_id='freefire')
  ) then
    raise exception using errcode='23505',
      message='لديك طلب مفتوح لنفس باقة Free Fire ومعرّف اللاعب. انتظر اكتماله أو إلغاءه قبل تكرار الطلب.';
  end if;

  select enabled,usd_syp_rate into v_enabled,v_rate
    from public.baro_manual_settings where id='main' for share;
  if coalesce(v_enabled,false) is not true then
    raise exception using errcode='55000',message='استقبال طلبات BARO متوقف حالياً من الإدارة.';
  end if;
  select * into v_product from public.leo_manual_products
    where product_code=p_product_code for share;
  if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
    raise exception using errcode='55000',message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
  end if;
  v_price:=case when p_wallet_currency='USD' then v_product.sale_price_usd else v_product.sale_price_syp end;
  if coalesce(v_price,0)<=0 then
    raise exception using errcode='22023',message='سعر المنتج غير متاح بعملة المحفظة المختارة.';
  end if;
  if p_wallet_currency='USD' then
    if v_coupon_code<>'' then
      v_price:=round(v_price,2);
    elsif v_price<>round(v_price,2) then
      raise exception using errcode='22023',message='سعر الدولار يجب ألا يتجاوز منزلتين عشريتين.';
    end if;
  end if;
  if p_wallet_currency='SYP' and (v_price<>trunc(v_price) or coalesce(v_rate,0)<=0) then
    raise exception using errcode='22023',message='سعر الليرة أو سعر الصرف غير صالح.';
  end if;
  if v_product.category_id='jawaker' and v_product.group_id='tokens' then
    if p_quantity<10000 or p_quantity>1000000 then
      raise exception using errcode='22023',message='كمية جواكر يجب أن تكون بين 10,000 و1,000,000.';
    end if;
  elsif p_quantity<>1 then
    raise exception using errcode='22023',message='هذا المنتج لا يقبل كمية متغيرة.';
  end if;
  if v_coupon_code<>'' then
    if p_quantity<>1 then
      raise exception using errcode='22023',message='القسيمة متاحة حالياً للطلبات ذات الكمية الواحدة فقط.';
    end if;
    select * into v_coupon from public.loyalty_coupons
      where user_id=p_user_id and upper(code)=v_coupon_code for update;
    if not found or v_coupon.status<>'active' or v_coupon.discount_amount_usd <> 1.00
       or v_coupon.points_spent<>1000 then
      raise exception using errcode='22023',message='القسيمة غير صالحة أو مستخدمة أو لا تخص حسابك.';
    end if;
    if coalesce(v_product.sale_price_usd,0)<=0 or v_product.supplier_cost_usd is null
       or v_product.supplier_cost_usd<=0 or v_product.supplier_cost_usd>=v_product.sale_price_usd then
      raise exception using errcode='55000',message='هذه الباقة غير مؤهلة للقسيمة لأن تكلفة المورد أو هامش الربح غير مؤكد.';
    end if;
    v_profit_usd:=round(v_product.sale_price_usd-v_product.supplier_cost_usd,4);
    v_discount_limit:=floor(v_profit_usd*0.90*100)/100;
    v_discount_usd:=least(v_coupon.discount_amount_usd,v_discount_limit);
    if v_discount_usd<0.01 then
      raise exception using errcode='55000',message='هامش ربح هذه الباقة لا يسمح بتطبيق خصم آمن للقسيمة.';
    end if;
    v_discount_amount:=case when p_wallet_currency='USD' then v_discount_usd else round(v_rate*v_discount_usd,0) end;
    if v_discount_amount<=0 or v_discount_amount>=v_price then
      raise exception using errcode='55000',message='قيمة الخصم أكبر من المبلغ المسموح لهذه الباقة.';
    end if;
    v_price:=v_price-v_discount_amount;
    v_coupon_id:=v_coupon.id;
  end if;

  if (select count(*) from public.leo_manual_orders
      where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
    raise exception using errcode='54000',message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
  end if;

  insert into public.wallets(user_id,balance_usd,balance_syp)
    values(p_user_id,0,0) on conflict(user_id) do nothing;
  select * into v_wallet from public.wallets where user_id=p_user_id for update;
  if (p_wallet_currency='USD' and v_wallet.balance_usd<v_price)
     or (p_wallet_currency='SYP' and v_wallet.balance_syp<v_price) then
    raise exception using errcode='22023',message='رصيد محفظتك غير كافٍ لإتمام هذا الطلب.';
  end if;

  insert into public.leo_manual_orders(
    user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,
    displayed_price_usd_snapshot,displayed_price_syp_snapshot,displayed_price_captured_at,
    displayed_exchange_rate_snapshot,payment_exchange_rate_snapshot,
    supplier_id_snapshot,supplier_cost_usd_snapshot,customer_price_usd,customer_price_syp,
    status,payment_status,payment_method,idempotency_key,coupon_id,coupon_discount_usd,
    coupon_discount_amount,coupon_discount_currency
  ) values (
    p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,
    v_product.sale_price_usd,v_product.sale_price_syp,v_now,v_rate,
    case when p_wallet_currency='USD' then 1 else v_rate end,
    v_product.supplier_id,v_product.supplier_cost_usd,
    case when p_wallet_currency='USD' then v_price else null end,
    case when p_wallet_currency='SYP' then v_price else null end,
    'paid','verified','wallet_'||pg_catalog.lower(p_wallet_currency),p_idempotency_key,
    v_coupon_id,v_discount_usd,v_discount_amount,case when v_coupon_id is null then null else p_wallet_currency end
  ) returning * into v_order;

  if v_coupon_id is not null then
    update public.loyalty_coupons set status='reserved',redeemed_at=null,
      redeemed_order_id=v_order.id,redeemed_order_type='baro_manual'
    where id=v_coupon_id and user_id=p_user_id and status='active';
    if not found then
      raise exception using errcode='55000',message='تعذر تثبيت استخدام القسيمة؛ تم إلغاء الطلب تلقائياً.';
    end if;
  end if;

  if p_wallet_currency='USD' then
    update public.wallets set balance_usd=balance_usd-v_price where user_id=p_user_id;
  else
    update public.wallets set balance_syp=balance_syp-v_price where user_id=p_user_id;
  end if;
  insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
  values(p_user_id,-v_price,p_wallet_currency,'baro_manual_order_hold',
    'حجز قيمة طلب BARO #'||pg_catalog.left(v_order.id::text,8))
  returning id into v_hold_tx;

  insert into public.baro_manual_wallet_holds(
    order_id,user_id,amount,currency,exchange_rate_snapshot,hold_transaction_id
  ) values(v_order.id,p_user_id,v_price,p_wallet_currency,
    case when p_wallet_currency='USD' then 1 else v_rate end,v_hold_tx);

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(v_order.id,p_user_id,'customer_order_wallet_reserved',pg_catalog.jsonb_build_object(
    'amount',v_price,'currency',p_wallet_currency,'player_id_confirmed',true,
    'wallet_transaction_id',v_hold_tx,'reserved_at',v_now,
    'coupon_discount_usd',v_discount_usd,'coupon_discount_amount',v_discount_amount,
    'coupon_discount_currency',case when v_coupon_id is null then null else p_wallet_currency end));

  return pg_catalog.jsonb_build_object('success',true,'replayed',false,'order_id',v_order.id,
    'status',v_order.status,'payment_status',v_order.payment_status,'wallet_changed',true,
    'wallet_settlement','reserved','reserved_amount',v_price,'currency',p_wallet_currency,
    'coupon_discount_usd',v_discount_usd,'coupon_discount_amount',v_discount_amount,
    'coupon_id',v_coupon_id);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_create_customer_order_without_global_gate(p_user_id uuid, p_product_code text, p_player_id text, p_quantity integer, p_customer_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_product public.leo_manual_products%rowtype; v_order public.leo_manual_orders%rowtype;
v_player text:=pg_catalog.btrim(coalesce(p_player_id,'')); v_note text:=pg_catalog.btrim(coalesce(p_customer_note,''));
begin
 if p_user_id is null or p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
 or pg_catalog.length(v_player)<3 or pg_catalog.length(v_player)>80 or v_player ~ '[[:cntrl:]]'
 or pg_catalog.length(v_note)>500 or p_quantity is null or p_quantity<1 or p_quantity>1000000 then
  raise exception using errcode='22023',message='بيانات طلب BARO غير صحيحة.';
 end if;
 select * into v_product from public.leo_manual_products where product_code=p_product_code for share;
 if not found or v_product.catalog_visible is not true or v_product.purchase_enabled is not true then
  raise exception using errcode='55000',message='هذا المنتج غير متاح للطلب اليدوي حالياً.';
 end if;
 if v_product.category_id='jawaker' and v_product.group_id='tokens' then
  if p_quantity<10000 or p_quantity>1000000 then raise exception using errcode='22023',message='كمية جواكر يجب أن تكون بين 10,000 و1,000,000.'; end if;
 elsif p_quantity<>1 then raise exception using errcode='22023',message='هذا المنتج لا يقبل كمية متغيرة.';
 end if;
 if (select count(*) from public.leo_manual_orders where user_id=p_user_id and created_at>pg_catalog.now()-interval '10 minutes')>=5 then
  raise exception using errcode='54000',message='وصلت للحد المؤقت للطلبات. حاول بعد قليل.';
 end if;
 insert into public.leo_manual_orders(user_id,product_code,player_id,product_name_snapshot,quantity,customer_note,status,payment_status)
 values(p_user_id,p_product_code,v_player,v_product.product_name,p_quantity,v_note,'pending','awaiting_quote') returning * into v_order;
 insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
 values(v_order.id,p_user_id,'customer_order_created',pg_catalog.jsonb_build_object('product_code',p_product_code,'quantity',p_quantity));
 return pg_catalog.jsonb_build_object('success',true,'order_id',v_order.id,'status',v_order.status,'payment_status',v_order.payment_status,'wallet_changed',false,'finance_posted',false);
end;$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_external_sale_create_atomic(p_admin_id uuid, p_product_name text, p_customer_name text, p_player_id text, p_supplier_id uuid, p_sale_amount numeric, p_sale_currency text, p_sale_exchange_rate numeric, p_supplier_cost_amount numeric, p_supplier_cost_currency text, p_supplier_cost_exchange_rate numeric, p_payment_method text, p_customer_reference text, p_supplier_reference text, p_notes text, p_idempotency_key text, p_execution_confirmed boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.baro_manual_external_sales%rowtype;
  v_supplier_name text;
  v_sale_rate numeric;
  v_cost_rate numeric;
  v_sale_usd numeric;
  v_cost_usd numeric;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'finance') then
    raise exception using errcode='42501',message='BARO finance permission required';
  end if;
  if p_execution_confirmed is distinct from true then
    raise exception using errcode='22023',message='لا يمكن ترحيل البيع قبل تأكيد القبض وتنفيذ الشحن.';
  end if;
  if p_product_name is null or char_length(btrim(p_product_name))<2 or char_length(p_product_name)>160
     or char_length(coalesce(p_customer_name,''))>120 or char_length(coalesce(p_player_id,''))>100
     or p_supplier_id is null
     or p_sale_amount is null or p_sale_amount<=0 or p_sale_amount>1000000000000
     or p_supplier_cost_amount is null or p_supplier_cost_amount<=0 or p_supplier_cost_amount>1000000000000
     or p_sale_currency is null or p_sale_currency not in ('USD','SYP')
     or p_supplier_cost_currency is null or p_supplier_cost_currency not in ('USD','SYP')
     or (p_sale_currency='SYP' and (p_sale_exchange_rate is null or p_sale_exchange_rate<=0))
     or (p_supplier_cost_currency='SYP' and (p_supplier_cost_exchange_rate is null or p_supplier_cost_exchange_rate<=0))
     or p_payment_method is null or p_payment_method not in ('sham_cash','cash','other')
     or char_length(coalesce(p_customer_reference,''))>160
     or char_length(coalesce(p_supplier_reference,''))>160
     or char_length(coalesce(p_notes,''))>1000
     or p_idempotency_key is null or char_length(btrim(p_idempotency_key))<8 or char_length(p_idempotency_key)>160 then
    raise exception using errcode='22023',message='بيانات البيع الخارجي غير مكتملة أو غير صحيحة.';
  end if;
  select s.name into v_supplier_name from public.baro_manual_suppliers s
  where s.id=p_supplier_id and s.is_active=true;
  if v_supplier_name is null then
    raise exception using errcode='22023',message='اختر مورداً نشطاً مسجلاً في BARO.';
  end if;
  v_sale_rate:=case when p_sale_currency='USD' then 1 else p_sale_exchange_rate end;
  v_cost_rate:=case when p_supplier_cost_currency='USD' then 1 else p_supplier_cost_exchange_rate end;
  v_sale_usd:=case when p_sale_currency='USD' then p_sale_amount else p_sale_amount/nullif(v_sale_rate,0) end;
  v_cost_usd:=case when p_supplier_cost_currency='USD' then p_supplier_cost_amount else p_supplier_cost_amount/nullif(v_cost_rate,0) end;
  insert into public.baro_manual_external_sales(
    product_name,customer_name,player_id,supplier_id,supplier_name_snapshot,sale_amount,sale_currency,
    sale_exchange_rate,sale_usd_equivalent,supplier_cost_amount,supplier_cost_currency,
    supplier_cost_exchange_rate,supplier_cost_usd_equivalent,payment_method,customer_reference,
    supplier_reference,notes,idempotency_key,created_by
  ) values (
    btrim(p_product_name),btrim(coalesce(p_customer_name,'')),btrim(coalesce(p_player_id,'')),
    p_supplier_id,v_supplier_name,p_sale_amount,p_sale_currency,v_sale_rate,v_sale_usd,
    p_supplier_cost_amount,p_supplier_cost_currency,v_cost_rate,v_cost_usd,p_payment_method,
    btrim(coalesce(p_customer_reference,'')),btrim(coalesce(p_supplier_reference,'')),
    btrim(coalesce(p_notes,'')),btrim(p_idempotency_key),p_admin_id
  ) on conflict(idempotency_key) do nothing returning * into v_sale;
  if v_sale.id is null then
    select * into v_sale from public.baro_manual_external_sales where idempotency_key=btrim(p_idempotency_key);
    if not found or v_sale.product_name is distinct from btrim(p_product_name)
       or v_sale.supplier_id is distinct from p_supplier_id
       or v_sale.sale_amount is distinct from p_sale_amount
       or v_sale.sale_currency is distinct from p_sale_currency
       or v_sale.supplier_cost_amount is distinct from p_supplier_cost_amount
       or v_sale.supplier_cost_currency is distinct from p_supplier_cost_currency
       or v_sale.sale_exchange_rate is distinct from v_sale_rate
       or v_sale.supplier_cost_exchange_rate is distinct from v_cost_rate
       or v_sale.customer_name is distinct from btrim(coalesce(p_customer_name,''))
       or v_sale.player_id is distinct from btrim(coalesce(p_player_id,''))
       or v_sale.payment_method is distinct from p_payment_method
       or v_sale.customer_reference is distinct from btrim(coalesce(p_customer_reference,''))
       or v_sale.supplier_reference is distinct from btrim(coalesce(p_supplier_reference,'')) then
      raise exception using errcode='22023',message='مفتاح العملية مستخدم مع بيانات بيع مختلفة.';
    end if;
    return jsonb_build_object('sale',to_jsonb(v_sale),'replayed',true);
  end if;
  insert into public.baro_manual_finance_entries(
    external_sale_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,
    status,description,external_reference,idempotency_key,created_by
  ) values
  (v_sale.id,'sale_received','مبيعات خارجية - '||left(v_sale.product_name,110),v_sale.sale_amount,
   v_sale.sale_currency,v_sale.sale_exchange_rate,v_sale.sale_usd_equivalent,'posted',
   'بيع خارجي منفذ ومقبوض؛ المورد: '||v_supplier_name,nullif(v_sale.customer_reference,''),
   'baro-ext-'||v_sale.id::text||'-sale',p_admin_id),
  (v_sale.id,'supplier_cost','تكلفة مورد - '||left(v_sale.product_name,110),v_sale.supplier_cost_amount,
   v_sale.supplier_cost_currency,v_sale.supplier_cost_exchange_rate,v_sale.supplier_cost_usd_equivalent,
   'posted','تكلفة المورد للعملية الخارجية: '||v_supplier_name,nullif(v_sale.supplier_reference,''),
   'baro-ext-'||v_sale.id::text||'-cost',p_admin_id);
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_external_sale_created','baro_manual_external_sale',v_sale.id::text,
    jsonb_build_object('product_name',v_sale.product_name,'supplier_id',v_sale.supplier_id,
      'sale_usd_equivalent',v_sale.sale_usd_equivalent,'supplier_cost_usd_equivalent',v_sale.supplier_cost_usd_equivalent,
      'profit_usd_equivalent',v_sale.profit_usd_equivalent,'payment_method',v_sale.payment_method));
  return jsonb_build_object('sale',to_jsonb(v_sale),'replayed',false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_finance_entry_atomic(p_admin_id uuid, p_order_id uuid, p_entry_type text, p_title text, p_amount numeric, p_currency text, p_exchange_rate numeric, p_description text, p_external_reference text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_entry public.baro_manual_finance_entries%rowtype;
  v_usd numeric;
  v_inserted boolean := false;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'finance') then
    raise exception using errcode='42501',message='BARO finance permission required';
  end if;
  if p_entry_type not in ('expense','commission','refund','adjustment','opening_balance')
     or p_title is null or char_length(btrim(p_title))<2 or char_length(p_title)>140
     or p_amount is null or p_amount<=0 or p_amount>1000000000000
     or p_currency not in ('USD','SYP')
     or (p_entry_type <> 'opening_balance' and p_currency='SYP' and (p_exchange_rate is null or p_exchange_rate<=0))
     or (p_entry_type = 'opening_balance' and (p_order_id is not null or coalesce(btrim(p_idempotency_key),'') = ''))
     or char_length(coalesce(p_description,''))>1000
     or char_length(coalesce(p_external_reference,''))>160
     or char_length(coalesce(p_idempotency_key,''))>160 then
    raise exception using errcode='22023',message='بيانات الحركة المالية غير صحيحة.';
  end if;
  v_usd := case
    when p_entry_type='opening_balance' then null
    when p_currency='USD' then p_amount
    else p_amount/nullif(p_exchange_rate,0)
  end;
  insert into public.baro_manual_finance_entries(
    order_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,
    status,description,external_reference,idempotency_key,created_by
  ) values (
    p_order_id,p_entry_type,btrim(p_title),p_amount,p_currency,
    case when p_entry_type='opening_balance' then null
         when p_currency='USD' then 1 else p_exchange_rate end,
    v_usd,'posted',coalesce(p_description,''),
    nullif(btrim(coalesce(p_external_reference,'')),''),
    nullif(btrim(coalesce(p_idempotency_key,'')),''),p_admin_id
  )
  on conflict (idempotency_key) do nothing
  returning * into v_entry;
  v_inserted := v_entry.id is not null;
  if not v_inserted and p_idempotency_key is not null then
    select * into v_entry from public.baro_manual_finance_entries where idempotency_key=p_idempotency_key;
    if not found or v_entry.entry_type is distinct from p_entry_type
       or v_entry.order_id is distinct from p_order_id
       or v_entry.amount is distinct from p_amount
       or v_entry.currency is distinct from p_currency then
      raise exception using errcode='22023',message='رقم الحركة المالية مستخدم مع بيانات مختلفة.';
    end if;
  end if;
  if v_entry.id is null then raise exception using errcode='40001',message='تعذر تسجيل الحركة المالية.'; end if;
  if v_inserted then
    insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
    values(p_admin_id,'baro_finance_entry_created','baro_manual_finance_entry',v_entry.id::text,
      jsonb_build_object('entry_type',v_entry.entry_type,'amount',v_entry.amount,'currency',v_entry.currency,'order_id',v_entry.order_id));
  end if;
  return jsonb_build_object('entry',to_jsonb(v_entry));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_has_permission(p_user_id uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p_user_id is not null and (
    public.admin_is_user(p_user_id)
    or exists (
      select 1 from public.baro_staff_permissions p
      where p.user_id=p_user_id and p.permission_key=p_permission and p.is_active=true
    )
    or exists (
      select 1 from public.baro_staff_permissions p
      where p.user_id=p_user_id and p.permission_key='view' and p.is_active=true and p_permission='view'
    )
  );
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_order_admin_update_atomic(p_admin_id uuid, p_order_id uuid, p_status text, p_quote_amount numeric, p_quote_currency text, p_payment_method text, p_payment_status text, p_customer_message text, p_supplier_cost_usd numeric, p_supplier_reference text, p_exception_reason text, p_internal_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_current public.leo_manual_orders%rowtype;
  v_order public.leo_manual_orders%rowtype;
  v_now timestamptz:=pg_catalog.now();
  v_usd numeric:=null;
  v_syp numeric:=null;
  v_transition_ok boolean:=false;
  v_sale_posted boolean:=false;
  v_cost_posted boolean:=false;
  v_finance_count integer:=0;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'orders') then
    raise exception using errcode='42501',message='BARO order permission required';
  end if;
  if p_order_id is null or p_status is null
     or p_status not in ('pending','awaiting_payment','paid','in_progress','awaiting_admin_confirmation','completed','failed','needs_review','cancelled')
     or p_payment_status is null or p_payment_status not in ('awaiting_quote','awaiting_payment','verified','failed')
     or (p_quote_amount is not null and (p_quote_amount<=0 or p_quote_amount>1000000000000))
     or (p_quote_currency is not null and p_quote_currency not in ('USD','SYP'))
     or (p_payment_method is not null and pg_catalog.length(p_payment_method)>60)
     or pg_catalog.length(coalesce(p_customer_message,''))>500
     or pg_catalog.length(coalesce(p_internal_notes,''))>2000
     or pg_catalog.length(coalesce(p_supplier_reference,''))>160
     or pg_catalog.length(coalesce(p_exception_reason,''))>500
     or (p_supplier_cost_usd is not null and (p_supplier_cost_usd<0 or p_supplier_cost_usd>1000000)) then
    raise exception using errcode='22023',message='بيانات تحديث طلب BARO غير صحيحة.';
  end if;

  select * into v_current from public.leo_manual_orders where id=p_order_id for update;
  if not found then raise exception using errcode='P0002',message='order not found'; end if;

  if p_status=v_current.status then
    v_transition_ok:=true;
  else
    v_transition_ok:=case v_current.status
      when 'pending' then p_status in ('awaiting_payment','needs_review','failed','cancelled')
      when 'awaiting_admin_confirmation' then p_status in ('awaiting_payment','needs_review','failed','cancelled')
      when 'awaiting_payment' then p_status in ('paid','needs_review','failed','cancelled')
      when 'paid' then p_status in ('in_progress','needs_review','failed')
      when 'in_progress' then p_status in ('completed','needs_review','failed')
      when 'needs_review' then p_status in ('awaiting_payment','paid','in_progress','failed','cancelled')
      when 'failed' then p_status='needs_review'
      else false end;
  end if;
  if not v_transition_ok then
    raise exception using errcode='55000',message='انتقال حالة الطلب غير مسموح.';
  end if;

  if p_status='awaiting_payment' and (
    p_quote_amount is null or p_quote_currency is null or p_payment_status<>'awaiting_payment'
    or pg_catalog.length(pg_catalog.btrim(coalesce(p_payment_method,'')))<2
  ) then
    raise exception using errcode='22023',message='إرسال عرض السعر يتطلب السعر والعملة وطريقة الدفع.';
  end if;
  if p_status='pending' and p_payment_status<>'awaiting_quote' then
    raise exception using errcode='22023',message='الطلب الجديد يجب أن يبقى بانتظار عرض السعر.';
  end if;
  if p_status in ('paid','in_progress','completed') and (
    p_payment_status<>'verified' or p_quote_amount is null or p_quote_currency is null
  ) then
    raise exception using errcode='22023',message='لا يمكن متابعة الشحن قبل تأكيد استلام الدفع يدوياً.';
  end if;
  if p_status='cancelled' and p_payment_status='verified' then
    raise exception using errcode='55000',message='الطلب المدفوع يحتاج تسوية مالية قبل إلغائه.';
  end if;
  if p_status='completed' and (
    coalesce(p_supplier_cost_usd,0)<=0 or
    (pg_catalog.length(pg_catalog.btrim(coalesce(p_supplier_reference,'')))<2
      and pg_catalog.length(pg_catalog.btrim(coalesce(p_exception_reason,'')))<5)
  ) then
    raise exception using errcode='22023',message='إكمال الطلب يتطلب التكلفة ومرجع التنفيذ أو سبب استثناء موثق.';
  end if;

  -- Once cash has been verified, its original customer amount/currency is immutable.
  if v_current.payment_status='verified' and (
    p_payment_status<>'verified'
    or (p_quote_currency='USD' and p_quote_amount is distinct from v_current.customer_price_usd)
    or (p_quote_currency='SYP' and p_quote_amount is distinct from v_current.customer_price_syp)
    or p_quote_currency is null
  ) then
    raise exception using errcode='55000',message='تم ترحيل المقبوض؛ لا يمكن تغيير مبلغ الدفع أو عملته. استخدم تسوية مالية موثقة.';
  end if;

  -- The supplier cost becomes immutable after completion; corrections must be separate audited adjustments.
  if v_current.status='completed' and p_supplier_cost_usd is distinct from v_current.supplier_cost_usd then
    raise exception using errcode='55000',message='تم ترحيل تكلفة الطلب المكتمل؛ لا يمكن تعديلها مباشرة. استخدم تسوية مالية موثقة.';
  end if;

  if p_quote_currency='USD' then v_usd:=p_quote_amount;
  elsif p_quote_currency='SYP' then v_syp:=p_quote_amount; end if;

  perform set_config('app.baro_actor_id',p_admin_id::text,true);
  update public.leo_manual_orders
  set status=p_status,customer_price_usd=v_usd,customer_price_syp=v_syp,
      payment_status=p_payment_status,
      payment_method=nullif(pg_catalog.btrim(coalesce(p_payment_method,'')),''),
      customer_message=coalesce(p_customer_message,''),
      supplier_cost_usd=p_supplier_cost_usd,
      supplier_reference=nullif(pg_catalog.btrim(coalesce(p_supplier_reference,'')),''),
      exception_reason=nullif(pg_catalog.btrim(coalesce(p_exception_reason,'')),''),
      internal_notes=coalesce(p_internal_notes,''),updated_at=v_now,
      completed_at=case when p_status='completed' then coalesce(v_current.completed_at,v_now) else v_current.completed_at end
  where id=p_order_id returning * into v_order;

  -- The AFTER trigger posts these entries in this same transaction. Fail closed if either is missing.
  select exists(
    select 1 from public.baro_manual_finance_entries
    where order_id=p_order_id and entry_type='sale_received' and status='posted'
      and amount_usd_equivalent is not null
  ) into v_sale_posted;
  select exists(
    select 1 from public.baro_manual_finance_entries
    where order_id=p_order_id and entry_type='supplier_cost' and status='posted'
      and amount_usd_equivalent is not null
  ) into v_cost_posted;

  if v_order.payment_status='verified' and not v_sale_posted then
    raise exception using errcode='55000',message='تعذر ترحيل مقبوض الطلب؛ تم إلغاء التحديث لحماية الدفتر المالي.';
  end if;
  if v_order.status='completed' and (not v_sale_posted or not v_cost_posted) then
    raise exception using errcode='55000',message='لا يمكن اعتماد اكتمال الطلب قبل وجود قيد المقبوض وقيد تكلفة المورد معاً.';
  end if;

  select count(*)::integer into v_finance_count
  from public.baro_manual_finance_entries
  where order_id=p_order_id and status='posted';

  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(p_order_id,p_admin_id,'admin_order_review',jsonb_build_object(
    'from',v_current.status,'to',p_status,'payment_status',p_payment_status,
    'quote_currency',p_quote_currency,'quote_amount',p_quote_amount,
    'sale_entry_posted',v_sale_posted,'supplier_cost_entry_posted',v_cost_posted,
    'finance_entry_count',v_finance_count));
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_manual_order_review','leo_manual_order',p_order_id::text,
    jsonb_build_object('from',v_current.status,'to',p_status,'payment_status',p_payment_status,
      'sale_entry_posted',v_sale_posted,'supplier_cost_entry_posted',v_cost_posted,
      'finance_entry_count',v_finance_count));

  return jsonb_build_object(
    'order',to_jsonb(v_order),
    'wallet_changed',false,
    'finance_posted',(v_order.status='completed' and v_order.payment_status='verified' and v_sale_posted and v_cost_posted),
    'finance_entries_count',v_finance_count,
    'sale_entry_posted',v_sale_posted,
    'supplier_cost_entry_posted',v_cost_posted
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_order_admin_update_wallet_aware(p_admin_id uuid, p_order_id uuid, p_status text, p_quote_amount numeric, p_quote_currency text, p_payment_method text, p_payment_status text, p_customer_message text, p_supplier_cost_usd numeric, p_supplier_reference text, p_exception_reason text, p_internal_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order public.leo_manual_orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_currency text;
  v_amount numeric;
  v_rate numeric;
  v_usd numeric;
  v_cost_posted boolean;
  v_sale_posted boolean;
  v_count integer;
  v_now timestamptz:=pg_catalog.now();
  v_from_status text;
  v_target_status text:=case when p_status='paid' then 'in_progress' else p_status end;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'orders') then
    raise exception using errcode='42501',message='BARO order permission required';
  end if;
  select * into v_order from public.leo_manual_orders where id=p_order_id for update;
  if not found then raise exception using errcode='P0002',message='order not found'; end if;
  v_from_status:=v_order.status;

  -- Preserve the complete, existing legacy workflow byte-for-byte via its original RPC.
  if v_order.wallet_charge_mode is distinct from 'wallet_on_completion' then
    return public.baro_manual_order_admin_update_atomic(
      p_admin_id,p_order_id,p_status,p_quote_amount,p_quote_currency,p_payment_method,
      p_payment_status,p_customer_message,p_supplier_cost_usd,p_supplier_reference,
      p_exception_reason,p_internal_notes);
  end if;

  if v_target_status not in ('pending','in_progress','completed','failed','needs_review','cancelled')
     or p_payment_status not in ('awaiting_quote','verified')
     or (p_quote_amount is not null and p_quote_amount is distinct from coalesce(v_order.customer_price_usd,v_order.customer_price_syp))
     or (p_quote_currency is not null and p_quote_currency is distinct from case when v_order.customer_price_usd is not null then 'USD' else 'SYP' end)
     or pg_catalog.length(coalesce(p_customer_message,''))>500
     or pg_catalog.length(coalesce(p_internal_notes,''))>2000
     or pg_catalog.length(coalesce(p_supplier_reference,''))>160
     or pg_catalog.length(coalesce(p_exception_reason,''))>500
     or (p_supplier_cost_usd is not null and (p_supplier_cost_usd<0 or p_supplier_cost_usd>1000000)) then
    raise exception using errcode='22023',message='بيانات تحديث طلب BARO المؤجل الخصم غير صحيحة.';
  end if;

  if v_order.status='completed' then
    if v_target_status='completed' and v_order.wallet_charged_at is not null then
      return pg_catalog.jsonb_build_object('order',to_jsonb(v_order),'wallet_changed',false,
        'wallet_charge_replayed',true,'finance_posted',true);
    end if;
    raise exception using errcode='55000',message='الطلب المكتمل لا يمكن تغيير حالته.';
  end if;
  if (v_order.status='pending' and v_target_status not in ('pending','in_progress','completed','failed','needs_review','cancelled'))
     or (v_order.status='in_progress' and v_target_status not in ('in_progress','completed','failed','needs_review'))
     or (v_order.status='needs_review' and v_target_status not in ('needs_review','in_progress','failed','cancelled'))
     or (v_order.status in ('failed','cancelled') and v_target_status<>v_order.status) then
    raise exception using errcode='55000',message='انتقال حالة طلب BARO غير مسموح.';
  end if;
  if v_target_status='completed' and (
    coalesce(p_supplier_cost_usd,0)<=0 or
    (pg_catalog.length(pg_catalog.btrim(coalesce(p_supplier_reference,'')))<2
      and pg_catalog.length(pg_catalog.btrim(coalesce(p_exception_reason,'')))<5)
  ) then
    raise exception using errcode='22023',message='إكمال الطلب يتطلب التكلفة ومرجع التنفيذ أو سبب استثناء موثق.';
  end if;

  if v_target_status='completed' and v_order.wallet_charged_at is null then
    v_currency:=case when v_order.payment_method='wallet_usd' then 'USD'
      when v_order.payment_method='wallet_syp' then 'SYP' else null end;
    v_amount:=case when v_currency='USD' then v_order.customer_price_usd
      when v_currency='SYP' then v_order.customer_price_syp else null end;
    if v_currency is null or coalesce(v_amount,0)<=0 then
      raise exception using errcode='55000',message='تعذر تحديد قيمة خصم محفظة طلب BARO.';
    end if;
    insert into public.wallets(user_id,balance_usd,balance_syp)
      values(v_order.user_id,0,0) on conflict(user_id) do nothing;
    select * into v_wallet from public.wallets where user_id=v_order.user_id for update;
    if (v_currency='USD' and v_wallet.balance_usd<v_amount)
       or (v_currency='SYP' and v_wallet.balance_syp<v_amount) then
      raise exception using errcode='22023',message='رصيد العميل غير كافٍ لإكمال الشحن. لم يتم إكمال الطلب ولم يُخصم أي مبلغ.';
    end if;
    if v_currency='USD' then
      update public.wallets set balance_usd=balance_usd-v_amount where user_id=v_order.user_id;
      v_rate:=1; v_usd:=v_amount;
    else
      v_rate:=v_order.payment_exchange_rate_snapshot;
      if coalesce(v_rate,0)<=0 then
        raise exception using errcode='55000',message='سعر الصرف المحفوظ للطلب غير صالح؛ أوقفنا الإكمال لحماية الحسابات.';
      end if;
      update public.wallets set balance_syp=balance_syp-v_amount where user_id=v_order.user_id;
      v_usd:=v_amount/v_rate;
    end if;
    insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description,baro_manual_order_id)
    values(v_order.user_id,-v_amount,v_currency,'baro_manual_wallet_charge',
      'خصم قيمة طلب BARO اليدوي #'||pg_catalog.left(v_order.id::text,8),v_order.id);
    insert into public.baro_manual_finance_entries(
      order_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,
      status,description,idempotency_key,created_by
    ) values(v_order.id,'sale_received','تحصيل طلب BARO من المحفظة',v_amount,v_currency,
      v_rate,v_usd,'posted','خصم محفظة العميل عند اكتمال الشحن اليدوي',
      'baro-wallet-sale-'||v_order.id::text,p_admin_id);
  end if;

  perform pg_catalog.set_config('app.baro_actor_id',p_admin_id::text,true);
  update public.leo_manual_orders set
    status=v_target_status,payment_status=case when v_target_status='completed' then 'verified' else 'awaiting_quote' end,
    customer_message=coalesce(p_customer_message,''),
    supplier_cost_usd=p_supplier_cost_usd,
    supplier_reference=nullif(pg_catalog.btrim(coalesce(p_supplier_reference,'')),''),
    exception_reason=nullif(pg_catalog.btrim(coalesce(p_exception_reason,'')),''),
    internal_notes=coalesce(p_internal_notes,''),updated_at=v_now,
    completed_at=case when v_target_status='completed' then coalesce(v_order.completed_at,v_now) else v_order.completed_at end,
    wallet_charged_at=case when v_target_status='completed' then coalesce(v_order.wallet_charged_at,v_now) else v_order.wallet_charged_at end
  where id=p_order_id returning * into v_order;

  select exists(select 1 from public.baro_manual_finance_entries
    where order_id=p_order_id and entry_type='sale_received' and status='posted') into v_sale_posted;
  select exists(select 1 from public.baro_manual_finance_entries
    where order_id=p_order_id and entry_type='supplier_cost' and status='posted') into v_cost_posted;
  if v_target_status='completed' and (not v_sale_posted or not v_cost_posted or v_order.wallet_charged_at is null) then
    raise exception using errcode='55000',message='تعذر تثبيت خصم المحفظة وقيود BARO معاً؛ تم التراجع عن العملية.';
  end if;
  select count(*)::integer into v_count from public.baro_manual_finance_entries
    where order_id=p_order_id and status='posted';
  insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
  values(p_order_id,p_admin_id,'admin_wallet_order_review',pg_catalog.jsonb_build_object(
    'from',v_from_status,'to',v_target_status,'wallet_charge_mode','wallet_on_completion',
    'wallet_charged',v_target_status='completed','sale_entry_posted',v_sale_posted,
    'supplier_cost_entry_posted',v_cost_posted,'finance_entry_count',v_count));
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_manual_wallet_order_review','leo_manual_order',p_order_id::text,
    pg_catalog.jsonb_build_object('from',v_from_status,'to',v_target_status,'wallet_charged',v_target_status='completed',
      'sale_entry_posted',v_sale_posted,'supplier_cost_entry_posted',v_cost_posted));
  return pg_catalog.jsonb_build_object('order',to_jsonb(v_order),
    'wallet_changed',v_target_status='completed','wallet_charge_replayed',false,
    'finance_posted',v_target_status='completed','finance_entries_count',v_count,
    'sale_entry_posted',v_sale_posted,'supplier_cost_entry_posted',v_cost_posted);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_post_finance_and_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_amount numeric;
  v_currency text;
  v_rate numeric;
  v_usd numeric;
  v_status_label text;
  v_actor uuid := nullif(current_setting('app.baro_actor_id',true),'')::uuid;
  v_customer_title text;
  v_customer_body text;
begin
  if new.payment_status='verified' and (tg_op='INSERT' or old.payment_status is distinct from new.payment_status) then
    if coalesce(new.customer_price_usd,0)>0 then
      v_amount:=new.customer_price_usd;v_currency:='USD';v_rate:=1;v_usd:=v_amount;
    elsif coalesce(new.customer_price_syp,0)>0 then
      v_amount:=new.customer_price_syp;v_currency:='SYP';v_rate:=new.payment_exchange_rate_snapshot;
      v_usd:=case when coalesce(v_rate,0)>0 then v_amount/v_rate else null end;
    else
      v_amount:=null;
    end if;
    if v_amount is not null then
      insert into public.baro_manual_finance_entries(
        order_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,status,description,idempotency_key,created_by
      ) values (
        new.id,'sale_received','تحصيل طلب BARO',v_amount,v_currency,v_rate,v_usd,'posted',
        'تسجيل تلقائي بعد تأكيد استلام الدفع يدوياً','baro-sale-'||new.id::text,v_actor
      ) on conflict do nothing;
    end if;
  end if;

  if new.status='completed' and coalesce(new.supplier_cost_usd,0)>0
     and (tg_op='INSERT' or old.status is distinct from new.status or old.supplier_cost_usd is distinct from new.supplier_cost_usd) then
    insert into public.baro_manual_finance_entries(
      order_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,status,description,idempotency_key,created_by
    ) values (
      new.id,'supplier_cost','تكلفة تنفيذ شحن BARO اليدوي',new.supplier_cost_usd,'USD',1,new.supplier_cost_usd,'posted',
      'تسجيل تكلفة التنفيذ اليدوي عند إكمال الطلب','baro-cost-'||new.id::text,v_actor
    ) on conflict do nothing;
  end if;

  if tg_op='INSERT' then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    select au.user_id,'admin','order_new','طلب BARO جديد',
      'وصل طلب شحن يدوي جديد يحتاج مراجعة الإدارة.','leo_manual_order',new.id
    from public.admin_users au;
  elsif old.status is distinct from new.status then
    v_status_label:=case new.status
      when 'pending' then 'طلب جديد'
      when 'awaiting_payment' then 'بانتظار الدفع'
      when 'paid' then 'تم تأكيد الدفع'
      when 'in_progress' then 'قيد التنفيذ'
      when 'completed' then 'مكتمل'
      when 'failed' then 'تعذر التنفيذ'
      when 'needs_review' then 'يحتاج مراجعة'
      when 'cancelled' then 'ملغي'
      else new.status end;
    v_customer_title:=case new.status
      when 'in_progress' then 'طلبك قيد التنفيذ'
      when 'completed' then 'تم اكتمال شحن طلبك'
      else 'تحديث طلب BARO' end;
    v_customer_body:=case new.status
      when 'in_progress' then 'تم استلام طلبك، والشحن حالياً قيد التنفيذ. سنرسل لك إشعاراً فور اكتمال العملية.'
      when 'completed' then 'تم شحن طلبك بنجاح! يرجى التحقق من وصول الرصيد إلى حسابك. شكراً لثقتك بـ BARAN GAME.'
      else coalesce(nullif(pg_catalog.btrim(new.customer_message),''),'تم تحديث حالة طلبك: '||v_status_label)
    end;
    insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type,entity_id)
    values(new.user_id,'customer','order_status',v_customer_title,v_customer_body,'leo_manual_order',new.id);
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_product_configure_atomic(p_admin_id uuid, p_product_code text, p_catalog_visible boolean, p_purchase_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_product public.leo_manual_products%rowtype;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception using errcode='42501',message='admin access required';
  end if;
  if p_product_code is null or p_catalog_visible is null or p_purchase_enabled is null then
    raise exception using errcode='22023',message='إعدادات إتاحة المنتج غير صحيحة.';
  end if;
  if p_purchase_enabled and not p_catalog_visible then
    raise exception using errcode='22023',message='يجب إظهار المنتج قبل فتح استقبال الطلبات.';
  end if;
  select * into v_product from public.leo_manual_products
  where product_code=p_product_code for update;
  if not found then
    raise exception using errcode='P0002',message='product not found';
  end if;
  if p_purchase_enabled
     and coalesce(v_product.sale_price_usd,0) <= 0
     and coalesce(v_product.sale_price_syp,0) <= 0 then
    raise exception using errcode='22023',message='يجب تحديد سعر بيع موجب قبل فتح استقبال الطلبات.';
  end if;
  update public.leo_manual_products
  set catalog_visible=p_catalog_visible,purchase_enabled=p_purchase_enabled,updated_at=pg_catalog.now()
  where product_code=p_product_code returning * into v_product;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_manual_product_configure','leo_manual_product',p_product_code,
    pg_catalog.jsonb_build_object('catalog_visible',p_catalog_visible,'purchase_enabled',p_purchase_enabled));
  return pg_catalog.jsonb_build_object('product',pg_catalog.to_jsonb(v_product));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_product_save_atomic(p_admin_id uuid, p_product_code text, p_supplier_cost_usd numeric, p_sale_price_usd numeric, p_sale_price_syp numeric, p_admin_notes text, p_catalog_visible boolean, p_purchase_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_pricing jsonb;
  v_config jsonb;
  v_product jsonb;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception using errcode='42501', message='admin access required';
  end if;
  if p_product_code is null
     or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or p_catalog_visible is null
     or p_purchase_enabled is null then
    raise exception using errcode='22023', message='إعدادات منتج BARO غير صحيحة.';
  end if;
  if p_purchase_enabled and (
    not p_catalog_visible
    or (coalesce(p_sale_price_usd,0) <= 0 and coalesce(p_sale_price_syp,0) <= 0)
  ) then
    raise exception using errcode='22023', message='يجب إظهار المنتج وتحديد سعر بيع موجب قبل فتح استقبال الطلبات.';
  end if;

  -- Both changes run in one database transaction. Any failure rolls back both.
  v_pricing := public.baro_manual_product_update_atomic(
    p_admin_id,p_product_code,p_supplier_cost_usd,p_sale_price_usd,p_sale_price_syp,p_admin_notes
  );
  v_config := public.baro_manual_product_configure_atomic(
    p_admin_id,p_product_code,p_catalog_visible,p_purchase_enabled
  );
  v_product := v_config->'product';
  return pg_catalog.jsonb_build_object(
    'product',v_product,
    'pricing',v_pricing,
    'catalog_visible',p_catalog_visible,
    'purchase_enabled',p_purchase_enabled
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_product_save_complete_atomic(p_admin_id uuid, p_product_code text, p_supplier_cost_usd numeric, p_sale_price_usd numeric, p_sale_price_syp numeric, p_admin_notes text, p_catalog_visible boolean, p_purchase_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_product public.leo_manual_products%rowtype;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'catalog') then
    raise exception using errcode='42501',message='BARO catalog permission required';
  end if;
  if p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
     or p_supplier_cost_usd is not null and (p_supplier_cost_usd<0 or p_supplier_cost_usd>1000000)
     or p_sale_price_usd is not null and (p_sale_price_usd<0 or p_sale_price_usd>1000000)
     or p_sale_price_syp is not null and (p_sale_price_syp<0 or p_sale_price_syp>100000000000)
     or char_length(coalesce(p_admin_notes,''))>1000
     or p_catalog_visible is null or p_purchase_enabled is null then
    raise exception using errcode='22023',message='بيانات منتج BARO غير صحيحة.';
  end if;
  if p_purchase_enabled and (
    not p_catalog_visible or coalesce(p_sale_price_usd,0)<=0 or coalesce(p_sale_price_syp,0)<=0
  ) then
    raise exception using errcode='22023',message='يجب إظهار المنتج وإدخال سعر موجب بالدولار والليرة قبل إتاحة الطلب.';
  end if;
  perform set_config('app.baro_actor_id',p_admin_id::text,true);
  select * into v_product from public.leo_manual_products where product_code=p_product_code for update;
  if not found then raise exception using errcode='P0002',message='BARO product not found'; end if;
  update public.leo_manual_products
  set supplier_cost_usd=p_supplier_cost_usd,
      sale_price_usd=p_sale_price_usd,
      sale_price_syp=p_sale_price_syp,
      admin_notes=coalesce(p_admin_notes,''),
      catalog_visible=p_catalog_visible,
      purchase_enabled=p_purchase_enabled,
      updated_at=now()
  where product_code=p_product_code
  returning * into v_product;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_manual_product_saved','leo_manual_product',p_product_code,
    jsonb_build_object('sale_price_usd',v_product.sale_price_usd,'sale_price_syp',v_product.sale_price_syp,
      'supplier_cost_usd',v_product.supplier_cost_usd,'catalog_visible',v_product.catalog_visible,
      'purchase_enabled',v_product.purchase_enabled));
  return jsonb_build_object('product',to_jsonb(v_product));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_product_update_atomic(p_admin_id uuid, p_product_code text, p_supplier_cost_usd numeric, p_sale_price_usd numeric, p_sale_price_syp numeric, p_admin_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_product public.leo_manual_products%rowtype;
begin
 if p_admin_id is null or not public.admin_is_user(p_admin_id) then raise exception using errcode='42501',message='admin access required'; end if;
 if (p_supplier_cost_usd is not null and p_supplier_cost_usd<0) or (p_sale_price_usd is not null and p_sale_price_usd<0)
 or (p_sale_price_syp is not null and p_sale_price_syp<0) or pg_catalog.length(coalesce(p_admin_notes,''))>1000 then
  raise exception using errcode='22023',message='invalid product pricing';
 end if;
 update public.leo_manual_products set supplier_cost_usd=p_supplier_cost_usd,sale_price_usd=p_sale_price_usd,sale_price_syp=p_sale_price_syp,
 admin_notes=coalesce(p_admin_notes,''),updated_at=pg_catalog.now() where product_code=p_product_code returning * into v_product;
 if not found then raise exception using errcode='P0002',message='product not found'; end if;
 insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
 values(p_admin_id,'leo_manual_product_update','leo_manual_product',p_product_code,
 pg_catalog.jsonb_build_object('supplier_cost_usd',p_supplier_cost_usd,'sale_price_usd',p_sale_price_usd,'sale_price_syp',p_sale_price_syp,
 'purchase_enabled',v_product.purchase_enabled,'catalog_visible',v_product.catalog_visible));
 return pg_catalog.jsonb_build_object('product',pg_catalog.to_jsonb(v_product),'purchase_enabled',v_product.purchase_enabled);
end;$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_set_enabled_atomic(p_admin_id uuid, p_enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_setting public.baro_manual_settings%rowtype;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception using errcode='42501',message='admin access required';
  end if;
  if p_enabled is null then
    raise exception using errcode='22023',message='حالة استقبال BARO غير صحيحة.';
  end if;
  update public.baro_manual_settings
  set enabled=p_enabled,updated_by=p_admin_id,updated_at=pg_catalog.now()
  where id='main' returning * into v_setting;
  if not found then
    raise exception using errcode='P0002',message='BARO settings row missing';
  end if;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_manual_global_toggle','baro_manual_settings','main',
    pg_catalog.jsonb_build_object('enabled',v_setting.enabled));
  return pg_catalog.jsonb_build_object('success',true,'manual_enabled',v_setting.enabled,
    'updated_at',v_setting.updated_at,'wallet_changed',false,'automatic_fulfillment_changed',false);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_settings_save_atomic(p_admin_id uuid, p_usd_syp_rate numeric, p_low_margin_percent numeric, p_default_currency text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.baro_manual_settings%rowtype;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'settings') then
    raise exception using errcode='42501',message='BARO settings permission required';
  end if;
  if (p_usd_syp_rate is not null and (p_usd_syp_rate<=0 or p_usd_syp_rate>1000000000))
     or p_low_margin_percent is null or p_low_margin_percent<0 or p_low_margin_percent>100
     or p_default_currency is null or p_default_currency not in ('USD','SYP') then
    raise exception using errcode='22023',message='إعدادات العملات وهامش الربح غير صحيحة.';
  end if;
  update public.baro_manual_settings
  set usd_syp_rate=p_usd_syp_rate,low_margin_percent=p_low_margin_percent,
      default_currency=p_default_currency,updated_by=p_admin_id,updated_at=now()
  where id='main'
  returning * into v_row;
  if not found then raise exception using errcode='P0002',message='BARO settings row missing'; end if;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_settings_updated','baro_manual_settings','main',
    jsonb_build_object('usd_syp_rate',p_usd_syp_rate,'low_margin_percent',p_low_margin_percent,'default_currency',p_default_currency));
  return jsonb_build_object('settings',to_jsonb(v_row));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_staff_permission_save_atomic(p_admin_id uuid, p_user_id uuid, p_permission_key text, p_is_active boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.baro_staff_permissions%rowtype;
begin
  if p_admin_id is null or not public.admin_is_user(p_admin_id) then
    raise exception using errcode='42501',message='admin access required';
  end if;
  if p_user_id is null or p_user_id=p_admin_id or p_permission_key not in ('view','catalog','orders','finance','suppliers','settings','staff','audit') or p_is_active is null then
    raise exception using errcode='22023',message='صلاحيات موظف BARO غير صحيحة.';
  end if;
  insert into public.baro_staff_permissions(user_id,permission_key,is_active,granted_by)
  values(p_user_id,p_permission_key,p_is_active,p_admin_id)
  on conflict(user_id,permission_key) do update
    set is_active=excluded.is_active,granted_by=excluded.granted_by,updated_at=now()
  returning * into v_row;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_staff_permission_updated','baro_staff_permission',p_user_id::text,
    jsonb_build_object('permission',p_permission_key,'active',p_is_active));
  return jsonb_build_object('permission',to_jsonb(v_row));
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_supplier_product_save_atomic(p_admin_id uuid, p_supplier_id uuid, p_product_code text, p_supplier_sku text, p_unit_cost numeric, p_currency text, p_lead_time_hours integer, p_is_preferred boolean, p_is_active boolean, p_notes text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rate numeric;
  v_cost_usd numeric;
  v_rate_snapshot numeric;
  v_row public.baro_manual_supplier_products%rowtype;
begin
  if p_admin_id is null or not public.baro_manual_has_permission(p_admin_id,'suppliers') then
    raise exception using errcode='42501',message='BARO supplier permission required';
  end if;
  if p_supplier_id is null or p_product_code is null
     or p_unit_cost is null or p_unit_cost<0 or p_unit_cost>1000000000
     or p_currency not in ('USD','SYP')
     or (p_lead_time_hours is not null and p_lead_time_hours<0)
     or char_length(coalesce(p_supplier_sku,''))>160
     or char_length(coalesce(p_notes,''))>1000 then
    raise exception using errcode='22023',message='بيانات ربط المورد بالمنتج غير صحيحة.';
  end if;
  select usd_syp_rate into v_rate from public.baro_manual_settings where id='main';
  if p_currency='SYP' then
    if coalesce(v_rate,0)<=0 then
      raise exception using errcode='22023',message='أدخل سعر صرف الدولار مقابل الليرة في إعدادات BARO أولاً.';
    end if;
    v_cost_usd:=p_unit_cost/v_rate;
    v_rate_snapshot:=v_rate;
  else
    v_cost_usd:=p_unit_cost;
    v_rate_snapshot:=1;
  end if;
  perform set_config('app.baro_actor_id',p_admin_id::text,true);
  insert into public.baro_manual_supplier_products(
    supplier_id,product_code,supplier_sku,unit_cost,currency,exchange_rate_snapshot,
    lead_time_hours,is_preferred,is_active,notes,updated_at
  ) values(
    p_supplier_id,p_product_code,nullif(btrim(coalesce(p_supplier_sku,'')),''),p_unit_cost,p_currency,v_rate_snapshot,
    p_lead_time_hours,coalesce(p_is_preferred,false),coalesce(p_is_active,true),coalesce(p_notes,''),now()
  )
  on conflict(supplier_id,product_code) do update set
    supplier_sku=excluded.supplier_sku,unit_cost=excluded.unit_cost,currency=excluded.currency,
    exchange_rate_snapshot=excluded.exchange_rate_snapshot,lead_time_hours=excluded.lead_time_hours,
    is_preferred=excluded.is_preferred,is_active=excluded.is_active,notes=excluded.notes,updated_at=now()
  returning * into v_row;
  update public.leo_manual_products
  set supplier_id=p_supplier_id,supplier_sku=nullif(btrim(coalesce(p_supplier_sku,'')),''),
      supplier_cost_currency=p_currency,supplier_cost_usd=v_cost_usd,updated_at=now()
  where product_code=p_product_code;
  if not found then raise exception using errcode='P0002',message='BARO product not found'; end if;
  insert into public.admin_audit_log(admin_id,action,entity_type,entity_id,details)
  values(p_admin_id,'baro_supplier_product_updated','baro_manual_supplier_product',v_row.id::text,
    jsonb_build_object('supplier_id',p_supplier_id,'product_code',p_product_code,'cost',p_unit_cost,
      'currency',p_currency,'exchange_rate_snapshot',v_rate_snapshot));
  return jsonb_build_object('supplier_product',to_jsonb(v_row),'supplier_cost_usd',v_cost_usd);
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_wallet_settle_after_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_hold public.baro_manual_wallet_holds%rowtype;
  v_tx uuid;
  v_actor uuid:=nullif(pg_catalog.current_setting('app.baro_actor_id',true),'')::uuid;
  v_usd numeric;
begin
  if tg_op<>'UPDATE' or new.status is not distinct from old.status then return new; end if;
  select * into v_hold from public.baro_manual_wallet_holds where order_id=new.id for update;
  if not found then return new; end if;

  if new.status='completed' then
    if v_hold.status<>'reserved' then
      raise exception using errcode='55000',message='حالة حجز محفظة الطلب غير صالحة لإكمال الشحن.';
    end if;
    update public.baro_manual_wallet_holds set status='captured',settled_at=pg_catalog.now()
      where order_id=new.id;
    insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
      values(new.id,v_actor,'customer_wallet_debit_captured',pg_catalog.jsonb_build_object(
        'amount',v_hold.amount,'currency',v_hold.currency,'captured_at',pg_catalog.now()));
  elsif new.status='failed' or new.status='cancelled' then
    if v_hold.status='reserved' then
      if v_hold.currency='USD' then
        update public.wallets set balance_usd=balance_usd+v_hold.amount where user_id=v_hold.user_id;
      else
        update public.wallets set balance_syp=balance_syp+v_hold.amount where user_id=v_hold.user_id;
      end if;
      insert into public.wallet_transactions(user_id,amount,currency,transaction_type,description)
        values(v_hold.user_id,v_hold.amount,v_hold.currency,'baro_manual_order_refund',
          'إرجاع قيمة طلب BARO #'||pg_catalog.left(new.id::text,8))
        returning id into v_tx;
      update public.baro_manual_wallet_holds set status='refunded',refund_transaction_id=v_tx,
        settled_at=pg_catalog.now() where order_id=new.id;
      v_usd:=case when v_hold.currency='USD' then v_hold.amount
        else v_hold.amount/nullif(v_hold.exchange_rate_snapshot,0) end;
      update public.baro_manual_finance_entries set status='void'
        where order_id=new.id and entry_type='sale_received' and status='posted';
      insert into public.baro_manual_finance_entries(
        order_id,entry_type,title,amount,currency,exchange_rate,amount_usd_equivalent,
        status,description,idempotency_key,created_by
      ) values(new.id,'refund','رد قيمة طلب BARO',v_hold.amount,v_hold.currency,
        v_hold.exchange_rate_snapshot,v_usd,'void',
        'رد تلقائي إلى محفظة الزبون بعد فشل تنفيذ الشحن','baro-wallet-refund-'||new.id::text,v_actor)
      on conflict(idempotency_key) do nothing;
      insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
        values(new.id,v_actor,'customer_wallet_refunded',pg_catalog.jsonb_build_object(
          'amount',v_hold.amount,'currency',v_hold.currency,'wallet_transaction_id',v_tx,
          'refunded_at',pg_catalog.now()));
    elsif v_hold.status='captured' then
      raise exception using errcode='55000',message='لا يمكن رد مبلغ تم تثبيته بعد اكتمال الطلب دون تسوية مستقلة.';
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_manual_wallet_settlement_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_hold public.baro_manual_wallet_holds%rowtype;
begin
  if tg_op='UPDATE' and new.status is distinct from old.status then
    select * into v_hold from public.baro_manual_wallet_holds
      where order_id=new.id for update;
    if found and v_hold.status='refunded'
       and new.status in ('paid','in_progress','completed') then
      raise exception using errcode='55000',message='تم رد مبلغ هذا الطلب إلى المحفظة؛ لا يمكن متابعة تنفيذه قبل إنشاء طلب مدفوع جديد.';
    end if;
    if found and v_hold.status='captured' and new.status in ('failed','cancelled') then
      raise exception using errcode='55000',message='الطلب المكتمل مالياً يحتاج تسوية إدارية مستقلة.';
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.baro_release_coupon_on_failed_baro_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op='UPDATE' and old.status is distinct from new.status and new.coupon_id is not null then
    if new.status='completed' then
      update public.loyalty_coupons
         set status='redeemed',redeemed_at=pg_catalog.now()
       where id=new.coupon_id and status='reserved'
         and redeemed_order_id=new.id and redeemed_order_type='baro_manual';
    elsif new.status in ('failed','cancelled') then
      update public.loyalty_coupons
         set status='active',redeemed_at=null,redeemed_order_id=null,redeemed_order_type=null
       where id=new.coupon_id and status='reserved'
         and redeemed_order_id=new.id and redeemed_order_type='baro_manual';
      if found then
        insert into public.leo_manual_order_events(order_id,actor_id,event_type,details)
        values(new.id,null,'customer_coupon_released',
          pg_catalog.jsonb_build_object('coupon_id',new.coupon_id,'reason','order_failed_or_cancelled'));
      end if;
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.block_banned_customer_writes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is not null and public.customer_account_is_banned(v_actor) then
    raise exception 'هذا الحساب موقوف حالياً. لا يمكن تنفيذ عمليات على الحساب أثناء الحظر.'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.capture_customer_auth_session()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_has_prior boolean;
  v_same_device boolean;
  v_event text;
  v_severity text;
begin
  if exists (select 1 from public.admin_users a where a.user_id = new.user_id) then
    return new;
  end if;
  select exists (
    select 1 from auth.sessions s
    where s.user_id = new.user_id and s.id <> new.id
  ) into v_has_prior;
  select exists (
    select 1 from auth.sessions s
    where s.user_id = new.user_id and s.id <> new.id
      and coalesce(s.user_agent,'') = coalesce(new.user_agent,'')
      and coalesce(s.ip::text,'') = coalesce(new.ip::text,'')
  ) into v_same_device;
  if v_has_prior and not v_same_device then
    v_event := 'customer_new_device_detected';
    v_severity := 'warning';
  else
    v_event := 'customer_login_session_created';
    v_severity := 'info';
  end if;
  insert into public.customer_security_events(user_id, actor_id, event_type, severity, details)
  values (
    new.user_id, new.user_id, v_event, v_severity,
    pg_catalog.jsonb_build_object(
      'source','supabase_auth_sessions',
      'device_fingerprint', pg_catalog.md5(coalesce(new.user_agent,'') || '|' || coalesce(new.ip::text,'')),
      'user_agent', pg_catalog.left(coalesce(new.user_agent,''),250),
      'has_previous_session', v_has_prior
    )
  );
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.consume_guest_support_rate_limit(p_key_hash text, p_window_start timestamp with time zone, p_limit integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer;
begin
  insert into baran_private.baran_guest_support_rate_limits(key_hash, window_start, request_count)
  values (p_key_hash, p_window_start, 1)
  on conflict (key_hash, window_start)
  do update set request_count = baran_private.baran_guest_support_rate_limits.request_count + 1
  returning request_count into v_count;

  return v_count <= greatest(1, least(p_limit, 100));
end;
$function$;
CREATE OR REPLACE FUNCTION public.customer_account_is_banned(p_user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.customer_account_controls c
    where c.user_id = p_user_id
      and c.status = 'banned'
      and (c.banned_until is null or c.banned_until > pg_catalog.now())
  );
$function$;
CREATE OR REPLACE FUNCTION public.get_my_baro_coupon_quote(p_product_code text, p_wallet_currency text, p_coupon_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_user_id uuid:=auth.uid(); v_product public.leo_manual_products%rowtype; v_coupon public.loyalty_coupons%rowtype;
 v_rate numeric; v_profit_usd numeric; v_discount_limit numeric; v_discount_usd numeric; v_discount_amount numeric; v_price numeric;
begin
 if v_user_id is null then raise exception using errcode='28000',message='سجّل الدخول أولاً للتحقق من القسيمة.'; end if;
 if p_wallet_currency not in ('USD','SYP') then raise exception using errcode='22023',message='عملة المحفظة غير صحيحة.'; end if;
 if p_product_code is null or p_product_code !~ '^LEO_[A-Z0-9_]{3,56}$'
   or p_coupon_code is null or pg_catalog.length(pg_catalog.btrim(p_coupon_code))>40 then
  raise exception using errcode='22023',message='بيانات القسيمة أو المنتج غير صحيحة.';
 end if;
 select * into v_coupon from public.loyalty_coupons
 where user_id=v_user_id and upper(code)=upper(pg_catalog.btrim(p_coupon_code)) and status='active';
 if not found or v_coupon.points_spent<>1000 or v_coupon.discount_amount_usd <> 1.00 then
  raise exception using errcode='22023',message='القسيمة غير صالحة أو مستخدمة أو لا تخص حسابك.';
 end if;
 select * into v_product from public.leo_manual_products
 where product_code=p_product_code and catalog_visible is true and purchase_enabled is true for share;
 if not found then raise exception using errcode='55000',message='هذه الباقة غير متاحة للطلب حالياً.'; end if;
 if coalesce(v_product.sale_price_usd,0)<=0 or coalesce(v_product.supplier_cost_usd,0)<=0
   or v_product.supplier_cost_usd>=v_product.sale_price_usd then
  raise exception using errcode='55000',message='لا يمكن التحقق من هامش ربح هذه الباقة للقسيمة.';
 end if;
 v_profit_usd:=round(v_product.sale_price_usd-v_product.supplier_cost_usd,4);
 v_discount_limit:=floor(v_profit_usd*0.90*100)/100;
 v_discount_usd:=least(v_coupon.discount_amount_usd,v_discount_limit);
 if v_discount_usd<0.01 then raise exception using errcode='55000',message='هامش ربح هذه الباقة لا يسمح بتطبيق خصم آمن للقسيمة.'; end if;
 select usd_syp_rate into v_rate from public.baro_manual_settings where id='main' for share;
 v_price:=case when p_wallet_currency='USD' then v_product.sale_price_usd else v_product.sale_price_syp end;
 if p_wallet_currency='USD' then v_price:=round(v_price,2); end if;
 if p_wallet_currency='SYP' and (coalesce(v_rate,0)<=0 or coalesce(v_price,0)<=0 or v_price<>trunc(v_price)) then
  raise exception using errcode='22023',message='سعر الليرة أو سعر الصرف غير صالح.';
 end if;
 v_discount_amount:=case when p_wallet_currency='USD' then v_discount_usd else round(v_rate*v_discount_usd,0) end;
 if v_discount_amount<=0 or v_discount_amount>=v_price then raise exception using errcode='55000',message='قيمة الخصم لا تناسب سعر هذه الباقة.'; end if;
 return pg_catalog.jsonb_build_object('coupon_code',v_coupon.code,'max_discount_usd',v_coupon.discount_amount_usd,
  'discount_usd',v_discount_usd,'discount_amount',v_discount_amount,'currency',p_wallet_currency,
  'original_price',v_price,'final_price',v_price-v_discount_amount);
end;
$function$;
CREATE OR REPLACE FUNCTION public.get_my_loyalty_coupons()
 RETURNS TABLE(coupon_id uuid, code text, discount_amount_usd numeric, status text, created_at timestamp with time zone, redeemed_at timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id,c.code,c.discount_amount_usd,c.status,c.created_at,c.redeemed_at
  from public.loyalty_coupons c
  where c.user_id = auth.uid()
  order by c.created_at desc;
$function$;
CREATE OR REPLACE FUNCTION public.get_my_loyalty_reward_config()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then
  raise exception using errcode='28000',message='سجّل الدخول أولاً لعرض إعدادات المكافآت.';
 end if;
 return pg_catalog.jsonb_build_object(
  'program_version',2,
  'points_per_coupon',1000,
  'coupon_value_usd',1.00,
  'base_points_per_usd',10,
  'bronze_gross_profit_reward_cap_percent',5,
  'platinum_gross_profit_reward_cap_percent',10,
  'tier_multipliers',pg_catalog.jsonb_build_object(
   'bronze',1.00,'silver',1.25,'gold',1.50,'platinum',2.00
  )
 );
end;
$function$;
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;

  insert into public.wallets (user_id)
  values (new.id)
  on conflict do nothing;

  insert into public.customer_loyalty (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.link_wallet_transaction_to_deposit_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_request_text text;
begin
  if new.deposit_request_id is null and new.description is not null then
    v_request_text := coalesce(
      (regexp_match(new.description, 'deposit request ([0-9a-f-]{36})', 'i'))[1],
      (regexp_match(new.description, 'الطلب ([0-9a-f-]{36})', 'i'))[1]
    );
    if v_request_text is not null then
      new.deposit_request_id := v_request_text::uuid;
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.mark_baran_notifications_read(p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  changed_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.baran_notifications
  set read_at = now()
  where recipient_id = auth.uid()
    and read_at is null
    and (p_ids is null or id = any(p_ids));

  get diagnostics changed_count = row_count;
  return changed_count;
end;
$function$;
CREATE OR REPLACE FUNCTION public.notify_admin_customer_registered()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.admin_users where user_id = new.id) then
    return new;
  end if;
  insert into public.baran_notifications
    (recipient_id, audience, kind, title, body, entity_type, entity_id)
  select user_id, 'admin', 'customer_registered', 'عميل جديد',
         'تم تسجيل حساب عميل جديد في BARAN GAME.',
         'customer', new.id
  from public.admin_users;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.notify_admin_order_failed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status in ('rejected', 'failed') and old.status is distinct from new.status then
    insert into public.baran_notifications
      (recipient_id, audience, kind, title, body, entity_type, entity_id)
    select user_id, 'admin', 'order_failed', 'طلب يحتاج متابعة',
           'تغيّرت حالة أحد الطلبات إلى ' || new.status || '. راجع تفاصيل الطلب.',
           'order', new.id
    from public.admin_users;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.price_new_homscard_product_on_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  current_unit_cost numeric;
  calculated_usd numeric;
BEGIN
  IF new.category not in ('game', 'app', 'wallet') THEN
    RETURN new;
  END IF;

  SELECT sp.unit_cost
    INTO current_unit_cost
  FROM public.supplier_products sp
  JOIN public.suppliers su ON su.id = sp.supplier_id
  WHERE sp.product_id = new.id
    AND su.name = 'HomsCard'
    AND sp.is_preferred = true
    AND upper(sp.currency) = 'USD'
    AND sp.unit_cost > 0
  ORDER BY sp.updated_at DESC
  LIMIT 1;

  IF current_unit_cost IS NULL THEN
    RETURN new;
  END IF;

  calculated_usd := round(
    current_unit_cost * (1 + coalesce(new.markup_percent, 4) / 100),
    2
  );

  IF calculated_usd > 0 THEN
    UPDATE public.products
       SET price_usd = greatest(coalesce(price_usd, 0), calculated_usd),
           updated_at = now()
     WHERE id = new.id;
  END IF;

  RETURN new;
END;
$function$;
CREATE OR REPLACE FUNCTION public.qualify_customer_referral_on_first_completed_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'completed' and old.status is distinct from new.status
     and (select count(*) from public.orders where user_id = new.user_id and status = 'completed') = 1 then
    update public.customer_referrals
      set status = 'qualified', qualified_order_id = new.id, qualified_at = now()
      where referred_user_id = new.user_id and status = 'pending';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.redeem_loyalty_coupon()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user_id uuid:=auth.uid(); v_balance bigint; v_code text; v_coupon_id uuid;
begin
 if v_user_id is null then raise exception 'يجب تسجيل الدخول أولاً'; end if;
 insert into public.customer_loyalty(user_id) values(v_user_id) on conflict(user_id) do nothing;
 select points_balance into v_balance from public.customer_loyalty where user_id=v_user_id for update;
 if coalesce(v_balance,0)<1000 then raise exception 'تحتاج إلى 1000 نقطة على الأقل للاستبدال'; end if;
 update public.customer_loyalty set points_balance=points_balance-1000,updated_at=now()
 where user_id=v_user_id returning points_balance into v_balance;
 v_code:='BARAN-'||upper(encode(extensions.gen_random_bytes(6),'hex'));
 insert into public.loyalty_coupons(user_id,code,discount_amount_usd,points_spent)
 values(v_user_id,v_code,1.00,1000) returning id into v_coupon_id;
 insert into public.loyalty_transactions(user_id,points,transaction_type,description)
 values(v_user_id,1000,'redeem','استبدال 1,000 نقطة بقسيمة خصم حتى 1 دولار');
 return jsonb_build_object('coupon_id',v_coupon_id,'code',v_code,'discount_amount_usd',1.00,
  'points_spent',1000,'remaining_points',v_balance,'status','active');
end;
$function$;
CREATE OR REPLACE FUNCTION public.register_customer_referral()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  entered_code text;
  referrer_id uuid;
begin
  select upper(btrim(coalesce(raw_user_meta_data->>'referral_code','')))
    into entered_code from auth.users where id = new.id;
  if entered_code is null or entered_code = '' then return new; end if;
  select id into referrer_id
    from public.profiles
    where upper(member_code) = entered_code and id <> new.id
    limit 1;
  if referrer_id is null then return new; end if;
  insert into public.customer_referrals(referrer_user_id,referred_user_id,referral_code)
  values(referrer_id,new.id,entered_code)
  on conflict (referred_user_id) do nothing;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.reprice_homscard_product_on_margin_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  current_unit_cost numeric;
  calculated_usd numeric;
BEGIN
  IF NEW.markup_percent IS NOT DISTINCT FROM OLD.markup_percent THEN
    RETURN NEW;
  END IF;

  SELECT sp.unit_cost
    INTO current_unit_cost
  FROM public.supplier_products sp
  JOIN public.suppliers su ON su.id = sp.supplier_id
  WHERE sp.product_id = NEW.id
    AND su.name = 'HomsCard'
    AND sp.is_preferred = true
    AND sp.currency = 'USD'
    AND sp.unit_cost > 0
  ORDER BY sp.updated_at DESC
  LIMIT 1;

  IF current_unit_cost IS NOT NULL THEN
    calculated_usd := round(current_unit_cost * (1 + NEW.markup_percent / 100), 2);
    IF calculated_usd > 0 THEN
      NEW.price_usd := greatest(coalesce(OLD.price_usd, 0), coalesce(NEW.price_usd, 0), calculated_usd);
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;
CREATE OR REPLACE FUNCTION public.set_order_price_snapshot()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  current_rate numeric;
  current_price numeric;
  current_price_syp numeric;
  product_group text;
  product_category text;
  market_rate numeric;
  fx_buffer numeric;
BEGIN
  SELECT p.price_usd, p.price_syp, p.catalog_group, p.category
    INTO current_price, current_price_syp, product_group, product_category
    FROM public.products p
   WHERE p.product_code = new.product_code
     AND p.is_active = true;

  IF current_price IS NULL OR current_price <= 0 THEN
    RAISE EXCEPTION 'Product is unavailable or has no valid USD price';
  END IF;

  IF product_category = 'telecom' THEN
    current_rate := 1.5;
  ELSIF product_group IN ('homscard_variable','homscard_fixed') THEN
    SELECT s.market_exchange_rate, s.fx_buffer_percent
      INTO market_rate, fx_buffer
      FROM public.store_settings s WHERE s.id = 'main';

    IF market_rate IS NULL OR market_rate <= 0 OR fx_buffer IS NULL OR fx_buffer < 0 THEN
      RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
    END IF;

    current_rate := market_rate * (1 + fx_buffer / 100) / 100;
  ELSE
    SELECT s.exchange_rate INTO current_rate
      FROM public.store_settings s WHERE s.id = 'main';
  END IF;

  IF current_rate IS NULL OR current_rate <= 0 THEN
    RAISE EXCEPTION 'Store exchange rate is unavailable';
  END IF;

  new.exchange_rate := current_rate;
  new.unit_price_usd := current_price;

  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    IF product_category = 'telecom' THEN
      new.unit_price_syp := greatest(ceil(current_price * 150), coalesce(current_price_syp, 0));
    ELSE
      new.unit_price_syp := greatest(round(current_price * current_rate), coalesce(current_price_syp, 0));
    END IF;
  ELSE
    new.unit_price_syp := round(current_price * current_rate);
  END IF;

  new.total_price_usd := CASE
    WHEN product_group IN ('homscard_variable','homscard_fixed')
      THEN round(current_price * new.quantity, 8)
    ELSE round(current_price * new.quantity, 4)
  END;

  IF product_group IN ('homscard_variable','homscard_fixed') THEN
    new.total_price_syp := round(new.unit_price_syp * new.quantity, 2);
  ELSE
    new.total_price_syp := round(current_price * current_rate * new.quantity, 2);
  END IF;

  RETURN new;
END;
$function$;
CREATE OR REPLACE FUNCTION public.set_product_price_syp_new_currency()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  commercial_rate_new numeric;
  calculated_price_syp numeric;
BEGIN
  SELECT CASE WHEN NEW.category = 'telecom' THEN 1.5 ELSE (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100 END
    INTO commercial_rate_new
    FROM public.store_settings s
   WHERE s.id = 'main';

  IF commercial_rate_new IS NULL OR commercial_rate_new <= 0 THEN
    RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
  END IF;

  IF NEW.price_usd IS NOT NULL AND NEW.price_usd > 0 THEN
    calculated_price_syp := CASE WHEN NEW.category = 'telecom' THEN ceil(NEW.price_usd * 150) ELSE round(NEW.price_usd * commercial_rate_new, 2) END;

    IF TG_OP = 'UPDATE' THEN
      -- An explicit paired decrease of both sale-price fields is a deliberate
      -- manual price decision. Preserve it; automatic repricing still cannot
      -- lower either field because it does not submit both lower values.
      IF NEW.price_syp IS NOT NULL
         AND OLD.price_syp IS NOT NULL
         AND NEW.price_syp < OLD.price_syp
         AND NEW.price_usd < OLD.price_usd THEN
        RETURN NEW;
      END IF;

      -- Keep the previous price and current FX calculation for ordinary
      -- updates, preventing unintended automatic decreases.
      NEW.price_syp := greatest(
        coalesce(OLD.price_syp, 0),
        coalesce(NEW.price_syp, 0),
        calculated_price_syp
      );
    ELSE
      NEW.price_syp := calculated_price_syp;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.sync_default_product_markup()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.product_markup_percent is not distinct from old.product_markup_percent then
    return new;
  end if;

  update public.products p
     set markup_percent = new.product_markup_percent,
         updated_at = now()
   where p.markup_percent = old.product_markup_percent
     and p.category in ('game','app')
     and exists (
       select 1
       from public.supplier_products sp
       join public.suppliers su on su.id = sp.supplier_id
       where sp.product_id = p.id
         and su.name = 'HomsCard'
         and sp.is_preferred = true
         and sp.currency = 'USD'
         and sp.unit_cost > 0
     );

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.sync_homscard_product_syp_price_floor()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  commercial_rate_new numeric;
BEGIN
  IF NEW.id <> 'main'
     OR (
       NEW.market_exchange_rate IS NOT DISTINCT FROM OLD.market_exchange_rate
       AND NEW.fx_buffer_percent IS NOT DISTINCT FROM OLD.fx_buffer_percent
     ) THEN
    RETURN NEW;
  END IF;

  commercial_rate_new := (NEW.market_exchange_rate * (1 + NEW.fx_buffer_percent / 100)) / 100;

  IF commercial_rate_new IS NULL OR commercial_rate_new <= 0 THEN
    RAISE EXCEPTION 'Store commercial exchange rate is unavailable';
  END IF;

  UPDATE public.products p
     SET price_syp = greatest(
       coalesce(p.price_syp, 0),
       round(p.price_usd * commercial_rate_new, 2)
     )
   WHERE p.price_usd > 0
     AND p.category IN ('game', 'app', 'telecom', 'wallet')
     AND EXISTS (
       SELECT 1
         FROM public.supplier_products sp
         JOIN public.suppliers su ON su.id = sp.supplier_id
        WHERE sp.product_id = p.id
          AND sp.is_preferred = true
          AND upper(sp.currency) = 'USD'
          AND lower(trim(su.name)) = 'homscard'
     );

  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.sync_homscard_product_usd_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  supplier_name text;
BEGIN
  IF NEW.is_preferred IS DISTINCT FROM true
     OR upper(coalesce(NEW.currency, '')) <> 'USD'
     OR NEW.unit_cost IS NULL
     OR NEW.unit_cost <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT s.name INTO supplier_name
  FROM public.suppliers s
  WHERE s.id = NEW.supplier_id;

  IF supplier_name IS DISTINCT FROM 'HomsCard' THEN
    RETURN NEW;
  END IF;

  UPDATE public.products p
  SET markup_percent = CASE WHEN p.category = 'telecom' THEN 2 ELSE p.markup_percent END,
      price_usd = CASE
        WHEN p.category = 'telecom' THEN greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * 1.02, 8)
        )
        ELSE greatest(
          coalesce(p.price_usd, 0),
          round(NEW.unit_cost * (1 + coalesce(p.markup_percent, 4) / 100), 2)
        )
      END,
      price_syp = CASE
        WHEN p.category = 'telecom' THEN greatest(coalesce(p.price_syp,0),ceil(greatest(coalesce(p.price_usd,0),round(NEW.unit_cost*1.02,8))*150))
        ELSE p.price_syp
      END,
      updated_at = now()
  FROM public.store_settings ss
  WHERE ss.id = 'main'
    AND p.id = NEW.product_id
    AND p.category IN ('game', 'app', 'telecom', 'wallet');

  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.sync_product_syp_prices()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  commercial_rate_new numeric;
begin
  select (s.market_exchange_rate * (1 + s.fx_buffer_percent / 100)) / 100
    into commercial_rate_new
    from public.store_settings s
   where s.id = 'main';

  if commercial_rate_new is null or commercial_rate_new <= 0 then
    raise exception 'Store commercial exchange rate is unavailable';
  end if;

  update public.products p
     set price_syp = greatest(coalesce(p.price_syp, 0), round(p.price_usd * commercial_rate_new, 2)),
         updated_at = now()
   where p.price_usd is not null
     and p.price_usd > 0
     and p.category in ('game','app')
     and exists (
       select 1
       from public.supplier_products sp
       join public.suppliers su on su.id = sp.supplier_id
       where sp.product_id = p.id
         and su.name = 'HomsCard'
         and sp.is_preferred = true
     )
     and round(p.price_usd * commercial_rate_new, 2) > coalesce(p.price_syp, 0);

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.validate_customer_feedback()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.feedback_type = 'review' then
    if not exists (
      select 1
      from public.orders o
      where o.id = new.order_id
        and o.user_id = (select auth.uid())
        and lower(o.status) in ('completed','fulfilled','delivered')
    ) then
      raise exception 'A review is allowed only for your completed order';
    end if;
  end if;
  return new;
end;
$function$;

ALTER TABLE public."account_recovery_audit" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "account_recovery_audit_service_role_only" ON public."account_recovery_audit" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);
ALTER TABLE public."admin_audit_log" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_audit_log_deny_client_access" ON public."admin_audit_log" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."admin_finance_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_finance_entries_deny_client_access" ON public."admin_finance_entries" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."admin_treasury_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."admin_users" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admin_users_select_self" ON public."admin_users" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));
ALTER TABLE public."admin_wallet_advances" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."ai_usage_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_admin_chat_presence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_admin_memory" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_admin_memory_deny_client_access" ON public."baran_admin_memory" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baran_admin_work_plan" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_admin_work_plan_deny_client_access" ON public."baran_admin_work_plan" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baran_auto_support_queue" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON public."baran_auto_support_queue" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baran_club_controls" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_customer_chat_presence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_direct_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_direct_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_guest_support_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_guest_support_tickets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_audit_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_audit_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_catalog_cache" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_catalog_change_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_catalog_sync_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_homscard_import_registry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_notification_preferences" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_notification_preferences_insert_own" ON public."baran_notification_preferences" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY "baran_notification_preferences_select_own" ON public."baran_notification_preferences" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY "baran_notification_preferences_update_own" ON public."baran_notification_preferences" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id)) WITH CHECK ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."baran_notifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_notifications_select_own" ON public."baran_notifications" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = recipient_id));
CREATE POLICY "baran_notifications_update_own_read_at" ON public."baran_notifications" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (((( SELECT auth.uid() AS uid) = recipient_id) AND (audience = 'customer'::text))) WITH CHECK (((( SELECT auth.uid() AS uid) = recipient_id) AND (audience = 'customer'::text)));
ALTER TABLE public."baran_push_delivery_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baran_push_subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_push_subscriptions_delete_own" ON public."baran_push_subscriptions" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
CREATE POLICY "baran_push_subscriptions_select_own" ON public."baran_push_subscriptions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."baran_staff_roles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_staff_roles_deny_client_access" ON public."baran_staff_roles" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baran_support_messages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_support_messages_deny_clients" ON public."baran_support_messages" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baran_visitor_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baro_manual_backup_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_manual_backups_deny_client_access" ON public."baro_manual_backup_snapshots" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_external_sales" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_manual_external_sales_deny_client_access" ON public."baro_manual_external_sales" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_finance_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_finance_deny_client_access" ON public."baro_manual_finance_entries" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_product_price_history" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_price_history_deny_client_access" ON public."baro_manual_product_price_history" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baro_manual_supplier_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_supplier_events_deny_client_access" ON public."baro_manual_supplier_events" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_supplier_products" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_supplier_products_deny_client_access" ON public."baro_manual_supplier_products" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_suppliers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_manual_suppliers_deny_client_access" ON public."baro_manual_suppliers" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."baro_manual_wallet_holds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."baro_staff_permissions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baro_staff_permissions_deny_client_access" ON public."baro_staff_permissions" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."coupon_redemptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "coupon_redemptions_deny_delete" ON public."coupon_redemptions" AS PERMISSIVE FOR DELETE TO "anon", "authenticated" USING (false);
CREATE POLICY "coupon_redemptions_deny_insert" ON public."coupon_redemptions" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (false);
CREATE POLICY "coupon_redemptions_deny_update" ON public."coupon_redemptions" AS PERMISSIVE FOR UPDATE TO "anon", "authenticated" USING (false) WITH CHECK (false);
CREATE POLICY "coupon_redemptions_select_scoped" ON public."coupon_redemptions" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((user_id = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
ALTER TABLE public."customer_account_controls" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_admin_notes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_auth_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_feedback" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "customer_feedback_insert_own" ON public."customer_feedback" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((( SELECT auth.uid() AS uid) = user_id) AND (status = 'pending'::text) AND (admin_reply IS NULL) AND (reviewed_at IS NULL) AND (reviewer_id IS NULL)));
CREATE POLICY "customer_feedback_select_allowed" ON public."customer_feedback" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((( SELECT auth.uid() AS uid) = user_id) OR ((feedback_type = 'review'::text) AND (status = 'approved'::text))));
ALTER TABLE public."customer_loyalty" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "customer_loyalty_deny_delete" ON public."customer_loyalty" AS PERMISSIVE FOR DELETE TO "anon", "authenticated" USING (false);
CREATE POLICY "customer_loyalty_deny_insert" ON public."customer_loyalty" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (false);
CREATE POLICY "customer_loyalty_deny_update" ON public."customer_loyalty" AS PERMISSIVE FOR UPDATE TO "anon", "authenticated" USING (false) WITH CHECK (false);
CREATE POLICY "customer_loyalty_select_own" ON public."customer_loyalty" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));
ALTER TABLE public."customer_presence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_referrals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_security_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."customer_vip_tags" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Customers can read their own VIP flag" ON public."customer_vip_tags" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."deposit_requests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own deposit requests" ON public."deposit_requests" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."fx_rate_snapshots" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."fx_rate_state" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."leo_manual_order_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."leo_manual_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."leo_manual_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."loyalty_coupons" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loyalty_coupons_no_client_access" ON public."loyalty_coupons" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."loyalty_tiers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public can read active loyalty tiers" ON public."loyalty_tiers" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ((is_active = true));
ALTER TABLE public."loyalty_transactions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "loyalty_transactions_deny_delete" ON public."loyalty_transactions" AS PERMISSIVE FOR DELETE TO "anon", "authenticated" USING (false);
CREATE POLICY "loyalty_transactions_deny_insert" ON public."loyalty_transactions" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (false);
CREATE POLICY "loyalty_transactions_deny_update" ON public."loyalty_transactions" AS PERMISSIVE FOR UPDATE TO "anon", "authenticated" USING (false) WITH CHECK (false);
CREATE POLICY "loyalty_transactions_select_own" ON public."loyalty_transactions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((user_id = ( SELECT auth.uid() AS uid)));
ALTER TABLE public."order_fulfillment" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "order_fulfillment_deny_client_access" ON public."order_fulfillment" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."order_status_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "order_status_events_deny_delete" ON public."order_status_events" AS PERMISSIVE FOR DELETE TO "anon", "authenticated" USING (false);
CREATE POLICY "order_status_events_deny_insert" ON public."order_status_events" AS PERMISSIVE FOR INSERT TO "anon", "authenticated" WITH CHECK (false);
CREATE POLICY "order_status_events_deny_update" ON public."order_status_events" AS PERMISSIVE FOR UPDATE TO "anon", "authenticated" USING (false) WITH CHECK (false);
CREATE POLICY "order_status_events_select_own" ON public."order_status_events" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_status_events.order_id) AND (o.user_id = ( SELECT auth.uid() AS uid))))));
ALTER TABLE public."orders" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own orders" ON public."orders" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."product_storefront_placements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "product_storefront_placements_admin_delete" ON public."product_storefront_placements" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "product_storefront_placements_admin_insert" ON public."product_storefront_placements" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "product_storefront_placements_admin_update" ON public."product_storefront_placements" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "product_storefront_placements_authenticated_read" ON public."product_storefront_placements" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))) OR ((is_visible = true) AND (EXISTS ( SELECT 1
   FROM storefront_categories c
  WHERE ((c.id = product_storefront_placements.category_id) AND (c.is_active = true)))))));
CREATE POLICY "product_storefront_placements_public_read" ON public."product_storefront_placements" AS PERMISSIVE FOR SELECT TO "anon" USING (((is_visible = true) AND (EXISTS ( SELECT 1
   FROM storefront_categories c
  WHERE ((c.id = product_storefront_placements.category_id) AND (c.is_active = true))))));
ALTER TABLE public."products" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "products_public_read_active_catalog" ON public."products" AS PERMISSIVE FOR SELECT TO "anon" USING (((is_active = true) OR (catalog_visible = true)));
CREATE POLICY "products_read_active_catalog" ON public."products" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((is_active = true) OR (catalog_visible = true)));
ALTER TABLE public."profiles" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own profile" ON public."profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = id));
CREATE POLICY "Update own profile" ON public."profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((( SELECT auth.uid() AS uid) = id)) WITH CHECK ((( SELECT auth.uid() AS uid) = id));
ALTER TABLE public."store_announcements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON public."store_announcements" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."store_campaigns" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "store_campaigns_admin_delete" ON public."store_campaigns" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "store_campaigns_admin_insert" ON public."store_campaigns" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "store_campaigns_admin_update" ON public."store_campaigns" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "store_campaigns_select_scoped" ON public."store_campaigns" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING ((((status = 'published'::text) AND ((starts_at IS NULL) OR (starts_at <= now())) AND ((ends_at IS NULL) OR (ends_at > now()))) OR ((auth.uid() IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))))));
ALTER TABLE public."store_coupons" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "store_coupons_admin_all" ON public."store_coupons" AS PERMISSIVE FOR ALL TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
ALTER TABLE public."store_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "store_settings_public_read" ON public."store_settings" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (true);
ALTER TABLE public."storefront_categories" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "storefront_categories_admin_delete" ON public."storefront_categories" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "storefront_categories_admin_insert" ON public."storefront_categories" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "storefront_categories_admin_update" ON public."storefront_categories" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "storefront_categories_authenticated_read" ON public."storefront_categories" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((is_active = true) OR (EXISTS ( SELECT 1
   FROM admin_users a
  WHERE (a.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY "storefront_categories_public_read" ON public."storefront_categories" AS PERMISSIVE FOR SELECT TO "anon" USING ((is_active = true));
ALTER TABLE public."supplier_products" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "supplier_products_deny_client_access" ON public."supplier_products" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."suppliers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "suppliers_deny_client_access" ON public."suppliers" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE public."wallet_transactions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own transactions" ON public."wallet_transactions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));
ALTER TABLE public."wallet_transfers" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "wallet_transfers_select_participant" ON public."wallet_transfers" AS PERMISSIVE FOR SELECT TO "authenticated" USING (((( SELECT auth.uid() AS uid) = sender_id) OR (( SELECT auth.uid() AS uid) = recipient_id)));
ALTER TABLE public."wallets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own wallet" ON public."wallets" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((( SELECT auth.uid() AS uid) = user_id));

-- App-owned private schemas. baran_private_backup is intentionally excluded.
CREATE SCHEMA IF NOT EXISTS private AUTHORIZATION postgres;
CREATE SCHEMA IF NOT EXISTS baran_private AUTHORIZATION postgres;

CREATE TABLE "baran_private"."baran_guest_support_rate_limits" (
  "key_hash" text NOT NULL,
  "window_start" timestamp with time zone NOT NULL,
  "request_count" integer DEFAULT 0 NOT NULL
);
CREATE TABLE "private"."baran_auto_support_secret" (
  "id" boolean DEFAULT true NOT NULL,
  "token" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_auto_support_settings" (
  "id" boolean DEFAULT true NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "process_backlog" boolean DEFAULT true NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_homscard_balance_poll_replays" (
  "request_hash" bytea NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);
CREATE TABLE "private"."baran_monitor_alerts" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "issue_code" text NOT NULL,
  "severity" text NOT NULL,
  "message" text NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "occurrences" integer DEFAULT 1 NOT NULL,
  "resolved_at" timestamp with time zone
);
CREATE TABLE "private"."baran_monitor_runs" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "result" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_payment_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "provider_key" text NOT NULL,
  "provider_event_id" text NOT NULL,
  "event_type" text NOT NULL,
  "intent_id" uuid,
  "processing_status" text DEFAULT 'received'::text NOT NULL,
  "payload_sha256" text,
  "received_at" timestamp with time zone DEFAULT now() NOT NULL,
  "processed_at" timestamp with time zone,
  "error_code" text,
  "safe_details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "deposit_request_id" uuid
);
CREATE TABLE "private"."baran_payment_intents" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid,
  "deposit_request_id" uuid,
  "provider_key" text NOT NULL,
  "amount" numeric(20,8) NOT NULL,
  "currency" text NOT NULL,
  "status" text DEFAULT 'pending'::text NOT NULL,
  "idempotency_key" text NOT NULL,
  "provider_transaction_id" text,
  "provider_reference" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "paid_at" timestamp with time zone,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "private"."baran_payment_provider_controls" (
  "provider_key" text NOT NULL,
  "provider_label" text NOT NULL,
  "integration_enabled" boolean DEFAULT false NOT NULL,
  "auto_credit_enabled" boolean DEFAULT false NOT NULL,
  "environment" text DEFAULT 'unconfigured'::text NOT NULL,
  "max_single_amount" numeric DEFAULT 0 NOT NULL,
  "daily_amount_limit" numeric DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" uuid,
  "last_verified_at" timestamp with time zone,
  "last_error_code" text,
  "daily_syp_limit" numeric DEFAULT 1000 NOT NULL,
  "daily_usd_limit" numeric DEFAULT 2 NOT NULL
);
CREATE TABLE "private"."baran_purchase_control_events" (
  "id" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "scope" text NOT NULL,
  "scope_key" text NOT NULL,
  "old_enabled" boolean,
  "new_enabled" boolean NOT NULL,
  "reason" text NOT NULL,
  "actor_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_purchase_controls" (
  "scope" text NOT NULL,
  "scope_key" text NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "note" text DEFAULT ''::text NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_supplier_api_configs" (
  "supplier_id" uuid NOT NULL,
  "adapter_key" text DEFAULT 'pending'::text NOT NULL,
  "api_base_url" text,
  "health_path" text,
  "balance_path" text,
  "create_order_path" text,
  "order_status_path" text,
  "auth_secret_name" text,
  "auth_header_name" text DEFAULT 'Authorization'::text NOT NULL,
  "auth_prefix" text DEFAULT 'Bearer '::text NOT NULL,
  "low_balance_threshold" numeric(18,4) DEFAULT 0 NOT NULL,
  "balance_currency" text DEFAULT 'USD'::text NOT NULL,
  "integration_enabled" boolean DEFAULT false NOT NULL,
  "execution_enabled" boolean DEFAULT false NOT NULL,
  "connection_status" text DEFAULT 'not_configured'::text NOT NULL,
  "last_health_check_at" timestamp with time zone,
  "last_balance_check_at" timestamp with time zone,
  "last_balance" numeric(18,4),
  "last_error" text,
  "updated_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "balance_poll_enabled" boolean DEFAULT false NOT NULL,
  "balance_poll_last_attempt_at" timestamp with time zone,
  "balance_poll_lease_expires_at" timestamp with time zone,
  "balance_poll_claim_token" text,
  "balance_poll_retry_after_until" timestamp with time zone
);
COMMENT ON COLUMN "private"."baran_supplier_api_configs"."balance_poll_enabled" IS 'Independent read-only HomsCard balance polling switch; defaults false and does not follow execution_enabled.';
COMMENT ON COLUMN "private"."baran_supplier_api_configs"."balance_poll_claim_token" IS 'Opaque one-use fencing token for the current scheduled profile poll claim.';
CREATE TABLE "private"."baran_supplier_balance_snapshots" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "supplier_id" uuid NOT NULL,
  "balance" numeric(18,4),
  "currency" text NOT NULL,
  "threshold" numeric(18,4) DEFAULT 0 NOT NULL,
  "status" text NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
CREATE TABLE "private"."baran_supplier_events" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "supplier_id" uuid,
  "order_id" uuid,
  "event_type" text NOT NULL,
  "severity" text DEFAULT 'info'::text NOT NULL,
  "message" text NOT NULL,
  "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "private"."baran_supplier_order_attempts" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL,
  "supplier_id" uuid NOT NULL,
  "attempt_number" integer NOT NULL,
  "idempotency_key" text NOT NULL,
  "attempt_status" text DEFAULT 'prepared'::text NOT NULL,
  "supplier_reference" text,
  "http_status" integer,
  "error_code" text,
  "error_message" text,
  "request_fingerprint" text,
  "response_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "supplier_order_uuid" uuid DEFAULT gen_random_uuid() NOT NULL
);

ALTER TABLE "baran_private"."baran_guest_support_rate_limits" ADD CONSTRAINT "baran_guest_support_rate_limits_pkey" PRIMARY KEY (key_hash, window_start);
ALTER TABLE "private"."baran_auto_support_secret" ADD CONSTRAINT "baran_auto_support_secret_id_check" CHECK (id);
ALTER TABLE "private"."baran_auto_support_secret" ADD CONSTRAINT "baran_auto_support_secret_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_auto_support_settings" ADD CONSTRAINT "baran_auto_support_settings_id_check" CHECK (id);
ALTER TABLE "private"."baran_auto_support_settings" ADD CONSTRAINT "baran_auto_support_settings_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_homscard_balance_poll_replays" ADD CONSTRAINT "baran_homscard_balance_poll_replays_hash_check" CHECK (octet_length(request_hash) = 32);
ALTER TABLE "private"."baran_homscard_balance_poll_replays" ADD CONSTRAINT "baran_homscard_balance_poll_replays_pkey" PRIMARY KEY (request_hash);
ALTER TABLE "private"."baran_monitor_alerts" ADD CONSTRAINT "baran_monitor_alerts_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_monitor_alerts" ADD CONSTRAINT "baran_monitor_alerts_severity_check" CHECK (severity = ANY (ARRAY['info'::text, 'warning'::text, 'critical'::text]));
ALTER TABLE "private"."baran_monitor_runs" ADD CONSTRAINT "baran_monitor_runs_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_event_type_check" CHECK (length(btrim(event_type)) >= 1 AND length(btrim(event_type)) <= 100);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_payload_sha256_check" CHECK (payload_sha256 IS NULL OR payload_sha256 ~ '^[a-f0-9]{64}$'::text);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_processing_status_check" CHECK (processing_status = ANY (ARRAY['received'::text, 'processed'::text, 'ignored'::text, 'failed'::text, 'review_required'::text]));
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_provider_event_id_check" CHECK (length(btrim(provider_event_id)) >= 1 AND length(btrim(provider_event_id)) <= 200);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_provider_key_check" CHECK (provider_key = ANY (ARRAY['sham_cash'::text, 'wallet'::text, 'manual'::text]));
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_provider_key_provider_event_id_key" UNIQUE (provider_key, provider_event_id);
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_safe_details_check" CHECK (jsonb_typeof(safe_details) = 'object'::text);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_exactly_one_target" CHECK (((order_id IS NOT NULL)::integer + (deposit_request_id IS NOT NULL)::integer) = 1);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_idempotency_key_check" CHECK (length(btrim(idempotency_key)) >= 8 AND length(btrim(idempotency_key)) <= 160);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_idempotency_key_key" UNIQUE (idempotency_key);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_metadata_check" CHECK (jsonb_typeof(metadata) = 'object'::text);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_provider_key_check" CHECK (provider_key = ANY (ARRAY['sham_cash'::text, 'wallet'::text, 'manual'::text]));
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'authorized'::text, 'paid'::text, 'failed'::text, 'cancelled'::text, 'refunded'::text, 'review_required'::text]));
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_auto_credit_check" CHECK (NOT auto_credit_enabled OR integration_enabled);
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_environment_check" CHECK (environment = ANY (ARRAY['unconfigured'::text, 'sandbox'::text, 'live'::text]));
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_error_check" CHECK (last_error_code IS NULL OR length(last_error_code) <= 100);
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_label_check" CHECK (length(btrim(provider_label)) >= 2 AND length(btrim(provider_label)) <= 120);
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_limits_check" CHECK (max_single_amount >= 0::numeric AND daily_amount_limit >= 0::numeric);
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_pkey" PRIMARY KEY (provider_key);
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_provider_key_check" CHECK (provider_key = 'sham_cash'::text);
ALTER TABLE "private"."baran_purchase_control_events" ADD CONSTRAINT "baran_purchase_control_events_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_purchase_controls" ADD CONSTRAINT "baran_purchase_controls_pkey" PRIMARY KEY (scope, scope_key);
ALTER TABLE "private"."baran_purchase_controls" ADD CONSTRAINT "baran_purchase_controls_scope_check" CHECK (scope = ANY (ARRAY['store'::text, 'supplier'::text, 'game'::text, 'product'::text]));
ALTER TABLE "private"."baran_purchase_controls" ADD CONSTRAINT "baran_purchase_controls_scope_key_valid" CHECK (scope = 'store'::text AND scope_key = 'checkout'::text OR scope = 'supplier'::text AND scope_key = 'homscard'::text OR scope = 'game'::text AND (scope_key = ANY (ARRAY['freefire'::text, 'pubg'::text, 'jawaker'::text])) OR scope = 'product'::text AND scope_key ~ '^[0-9]{1,10}$'::text);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_adapter_key_check" CHECK (adapter_key = 'homscard'::text);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_balance_currency_check" CHECK (balance_currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_connection_status_check" CHECK (connection_status = ANY (ARRAY['not_configured'::text, 'pending_credentials'::text, 'ready'::text, 'degraded'::text, 'offline'::text, 'disabled'::text]));
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_low_balance_threshold_check" CHECK (low_balance_threshold >= 0::numeric);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_pkey" PRIMARY KEY (supplier_id);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_poll_claim_pair_check" CHECK (balance_poll_claim_token IS NULL AND balance_poll_lease_expires_at IS NULL OR balance_poll_claim_token IS NOT NULL AND balance_poll_claim_token ~ '^[0-9a-f]{64}$'::text AND balance_poll_lease_expires_at IS NOT NULL);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "supplier_api_base_url_https" CHECK (api_base_url IS NULL OR api_base_url ~ '^https://'::text);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "supplier_api_header_name_safe" CHECK (auth_header_name ~ '^[A-Za-z0-9-]{1,64}$'::text);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "supplier_api_paths_relative" CHECK ((health_path IS NULL OR health_path !~ '^https?://'::text AND health_path !~ '\.\.'::text AND length(health_path) <= 240) AND (balance_path IS NULL OR balance_path !~ '^https?://'::text AND balance_path !~ '\.\.'::text AND length(balance_path) <= 240) AND (create_order_path IS NULL OR create_order_path !~ '^https?://'::text AND create_order_path !~ '\.\.'::text AND length(create_order_path) <= 240) AND (order_status_path IS NULL OR order_status_path !~ '^https?://'::text AND order_status_path !~ '\.\.'::text AND length(order_status_path) <= 240));
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "supplier_api_secret_name_format" CHECK (auth_secret_name IS NULL OR auth_secret_name ~ '^[A-Z][A-Z0-9_]{2,99}$'::text);
ALTER TABLE "private"."baran_supplier_balance_snapshots" ADD CONSTRAINT "baran_supplier_balance_snapshots_currency_check" CHECK (currency = ANY (ARRAY['USD'::text, 'SYP'::text]));
ALTER TABLE "private"."baran_supplier_balance_snapshots" ADD CONSTRAINT "baran_supplier_balance_snapshots_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_supplier_balance_snapshots" ADD CONSTRAINT "baran_supplier_balance_snapshots_status_check" CHECK (status = ANY (ARRAY['ok'::text, 'low'::text, 'unknown'::text, 'error'::text]));
ALTER TABLE "private"."baran_supplier_balance_snapshots" ADD CONSTRAINT "baran_supplier_balance_snapshots_threshold_check" CHECK (threshold >= 0::numeric);
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_event_type_check" CHECK (event_type = ANY (ARRAY['configuration'::text, 'health_check'::text, 'balance_check'::text, 'order_submit'::text, 'order_status'::text, 'refund'::text, 'error'::text, 'simulation'::text, 'supplier_topup_evidence'::text]));
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_message_check" CHECK (length(message) >= 2 AND length(message) <= 500);
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_pkey" PRIMARY KEY (id);
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_severity_check" CHECK (severity = ANY (ARRAY['info'::text, 'warning'::text, 'error'::text, 'critical'::text]));
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_attempt_number_check" CHECK (attempt_number > 0);
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_attempt_status_check" CHECK (attempt_status = ANY (ARRAY['prepared'::text, 'sent'::text, 'accepted'::text, 'processing'::text, 'succeeded'::text, 'failed'::text, 'unknown'::text, 'cancelled'::text]));
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_order_id_attempt_number_key" UNIQUE (order_id, attempt_number);
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_pkey" PRIMARY KEY (id);

ALTER SEQUENCE "undefined"."baran_monitor_alerts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;
ALTER SEQUENCE "undefined"."baran_monitor_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;
ALTER SEQUENCE "undefined"."baran_purchase_control_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 RESTART WITH 1 CACHE 1 NO CYCLE;

CREATE INDEX baran_homscard_balance_poll_replays_expiry_idx ON private.baran_homscard_balance_poll_replays USING btree (expires_at);
CREATE INDEX baran_monitor_alerts_issue_open_idx ON private.baran_monitor_alerts USING btree (issue_code, last_seen_at DESC) WHERE (resolved_at IS NULL);
CREATE INDEX baran_monitor_runs_checked_at_idx ON private.baran_monitor_runs USING btree (checked_at DESC);
CREATE UNIQUE INDEX baran_payment_events_deposit_request_id_uidx ON private.baran_payment_events USING btree (deposit_request_id) WHERE (deposit_request_id IS NOT NULL);
CREATE INDEX baran_payment_events_intent_id_idx ON private.baran_payment_events USING btree (intent_id) WHERE (intent_id IS NOT NULL);
CREATE INDEX baran_payment_intents_deposit_idx ON private.baran_payment_intents USING btree (deposit_request_id, created_at DESC) WHERE (deposit_request_id IS NOT NULL);
CREATE UNIQUE INDEX baran_payment_intents_one_wallet_payment_per_order ON private.baran_payment_intents USING btree (order_id) WHERE ((provider_key = 'wallet'::text) AND (order_id IS NOT NULL));
CREATE INDEX baran_payment_intents_order_idx ON private.baran_payment_intents USING btree (order_id, created_at DESC) WHERE (order_id IS NOT NULL);
CREATE UNIQUE INDEX baran_payment_intents_provider_tx_unique ON private.baran_payment_intents USING btree (provider_key, provider_transaction_id) WHERE (provider_transaction_id IS NOT NULL);
CREATE INDEX baran_payment_provider_controls_updated_by_idx ON private.baran_payment_provider_controls USING btree (updated_by) WHERE (updated_by IS NOT NULL);
CREATE INDEX baran_supplier_api_configs_updated_by_idx ON private.baran_supplier_api_configs USING btree (updated_by);
CREATE INDEX baran_supplier_balance_latest_idx ON private.baran_supplier_balance_snapshots USING btree (supplier_id, checked_at DESC);
CREATE INDEX baran_supplier_events_order_idx ON private.baran_supplier_events USING btree (order_id);
CREATE INDEX baran_supplier_events_supplier_created_idx ON private.baran_supplier_events USING btree (supplier_id, created_at DESC);
CREATE INDEX baran_supplier_attempts_idempotency_idx ON private.baran_supplier_order_attempts USING btree (idempotency_key, created_at DESC);
CREATE INDEX baran_supplier_attempts_order_created_idx ON private.baran_supplier_order_attempts USING btree (order_id, created_at DESC);
CREATE INDEX baran_supplier_attempts_started_at_idx ON private.baran_supplier_order_attempts USING btree (started_at DESC);
CREATE INDEX baran_supplier_attempts_supplier_idx ON private.baran_supplier_order_attempts USING btree (supplier_id);
CREATE INDEX baran_supplier_attempts_supplier_started_idx ON private.baran_supplier_order_attempts USING btree (supplier_id, started_at DESC);

-- Add foreign keys only after all referenced unique indexes exist.
ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_admin_id_fkey" FOREIGN KEY (admin_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."account_recovery_audit" ADD CONSTRAINT "account_recovery_audit_target_user_id_fkey" FOREIGN KEY (target_user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."admin_audit_log" ADD CONSTRAINT "admin_audit_log_admin_id_fkey" FOREIGN KEY (admin_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_deposit_request_id_fkey" FOREIGN KEY (deposit_request_id) REFERENCES deposit_requests(id) ON DELETE RESTRICT;
ALTER TABLE public."admin_finance_entries" ADD CONSTRAINT "admin_finance_entries_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE public."admin_users" ADD CONSTRAINT "admin_users_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_finance_entry_id_fkey" FOREIGN KEY (finance_entry_id) REFERENCES admin_finance_entries(id);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE public."admin_wallet_advances" ADD CONSTRAINT "admin_wallet_advances_wallet_transaction_id_fkey" FOREIGN KEY (wallet_transaction_id) REFERENCES wallet_transactions(id);
ALTER TABLE public."baran_admin_chat_presence" ADD CONSTRAINT "baran_admin_chat_presence_admin_user_id_fkey" FOREIGN KEY (admin_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_admin_chat_presence" ADD CONSTRAINT "baran_admin_chat_presence_conversation_id_fkey" FOREIGN KEY (conversation_id) REFERENCES baran_direct_conversations(id) ON DELETE CASCADE;
ALTER TABLE public."baran_admin_memory" ADD CONSTRAINT "baran_admin_memory_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_assigned_to_fkey" FOREIGN KEY (assigned_to) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."baran_admin_work_plan" ADD CONSTRAINT "baran_admin_work_plan_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."baran_auto_support_queue" ADD CONSTRAINT "baran_auto_support_queue_feedback_id_fkey" FOREIGN KEY (feedback_id) REFERENCES customer_feedback(id) ON DELETE CASCADE;
ALTER TABLE public."baran_customer_chat_presence" ADD CONSTRAINT "baran_customer_chat_presence_conversation_id_fkey" FOREIGN KEY (conversation_id) REFERENCES baran_direct_conversations(id) ON DELETE CASCADE;
ALTER TABLE public."baran_customer_chat_presence" ADD CONSTRAINT "baran_customer_chat_presence_customer_user_id_fkey" FOREIGN KEY (customer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_direct_conversations" ADD CONSTRAINT "baran_direct_conversations_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_direct_conversations" ADD CONSTRAINT "baran_direct_conversations_started_by_fkey" FOREIGN KEY (started_by) REFERENCES auth.users(id);
ALTER TABLE public."baran_direct_messages" ADD CONSTRAINT "baran_direct_messages_conversation_id_fkey" FOREIGN KEY (conversation_id) REFERENCES baran_direct_conversations(id) ON DELETE CASCADE;
ALTER TABLE public."baran_direct_messages" ADD CONSTRAINT "baran_direct_messages_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id);
ALTER TABLE public."baran_guest_support_messages" ADD CONSTRAINT "baran_guest_support_messages_ticket_id_fkey" FOREIGN KEY (ticket_id) REFERENCES baran_guest_support_tickets(id) ON DELETE CASCADE;
ALTER TABLE public."baran_homscard_audit_items" ADD CONSTRAINT "baran_homscard_audit_items_run_id_fkey" FOREIGN KEY (run_id) REFERENCES baran_homscard_audit_runs(run_id) ON DELETE CASCADE;
ALTER TABLE public."baran_homscard_audit_runs" ADD CONSTRAINT "baran_homscard_audit_runs_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."baran_homscard_catalog_change_events" ADD CONSTRAINT "baran_homscard_catalog_change_events_sync_run_id_fkey" FOREIGN KEY (sync_run_id) REFERENCES baran_homscard_catalog_sync_runs(id) ON DELETE CASCADE;
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE public."baran_homscard_import_registry" ADD CONSTRAINT "baran_homscard_import_registry_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT;
ALTER TABLE public."baran_notification_preferences" ADD CONSTRAINT "baran_notification_preferences_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_notifications" ADD CONSTRAINT "baran_notifications_recipient_id_fkey" FOREIGN KEY (recipient_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_push_delivery_logs" ADD CONSTRAINT "baran_push_delivery_logs_notification_id_fkey" FOREIGN KEY (notification_id) REFERENCES baran_notifications(id) ON DELETE CASCADE;
ALTER TABLE public."baran_push_subscriptions" ADD CONSTRAINT "baran_push_subscriptions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_staff_roles" ADD CONSTRAINT "baran_staff_roles_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."baran_staff_roles" ADD CONSTRAINT "baran_staff_roles_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_feedback_id_fkey" FOREIGN KEY (feedback_id) REFERENCES customer_feedback(id) ON DELETE CASCADE;
ALTER TABLE public."baran_support_messages" ADD CONSTRAINT "baran_support_messages_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_external_sales" ADD CONSTRAINT "baro_manual_external_sales_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES baro_manual_suppliers(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_external_sale_id_fkey" FOREIGN KEY (external_sale_id) REFERENCES baro_manual_external_sales(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_order_id_fkey" FOREIGN KEY (order_id) REFERENCES leo_manual_orders(id);
ALTER TABLE public."baro_manual_finance_entries" ADD CONSTRAINT "baro_manual_finance_entries_reversal_of_fkey" FOREIGN KEY (reversal_of) REFERENCES baro_manual_finance_entries(id);
ALTER TABLE public."baro_manual_product_price_history" ADD CONSTRAINT "baro_manual_product_price_history_product_code_fkey" FOREIGN KEY (product_code) REFERENCES leo_manual_products(product_code);
ALTER TABLE public."baro_manual_settings" ADD CONSTRAINT "baro_manual_settings_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE public."baro_manual_supplier_events" ADD CONSTRAINT "baro_manual_supplier_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES leo_manual_orders(id);
ALTER TABLE public."baro_manual_supplier_events" ADD CONSTRAINT "baro_manual_supplier_events_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES baro_manual_suppliers(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_product_code_fkey" FOREIGN KEY (product_code) REFERENCES leo_manual_products(product_code);
ALTER TABLE public."baro_manual_supplier_products" ADD CONSTRAINT "baro_manual_supplier_products_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES baro_manual_suppliers(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_hold_transaction_id_fkey" FOREIGN KEY (hold_transaction_id) REFERENCES wallet_transactions(id);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_order_id_fkey" FOREIGN KEY (order_id) REFERENCES leo_manual_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_refund_transaction_id_fkey" FOREIGN KEY (refund_transaction_id) REFERENCES wallet_transactions(id);
ALTER TABLE public."baro_manual_wallet_holds" ADD CONSTRAINT "baro_manual_wallet_holds_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES store_coupons(id) ON DELETE RESTRICT;
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE public."coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."customer_account_controls" ADD CONSTRAINT "customer_account_controls_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE public."customer_account_controls" ADD CONSTRAINT "customer_account_controls_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_admin_notes" ADD CONSTRAINT "customer_admin_notes_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."customer_admin_notes" ADD CONSTRAINT "customer_admin_notes_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_assigned_admin_id_fkey" FOREIGN KEY (assigned_admin_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES auth.users(id);
ALTER TABLE public."customer_feedback" ADD CONSTRAINT "customer_feedback_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_loyalty" ADD CONSTRAINT "customer_loyalty_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_presence" ADD CONSTRAINT "customer_presence_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_qualified_order_id_fkey" FOREIGN KEY (qualified_order_id) REFERENCES orders(id) ON DELETE SET NULL;
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_referred_user_id_fkey" FOREIGN KEY (referred_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_referrer_user_id_fkey" FOREIGN KEY (referrer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."customer_referrals" ADD CONSTRAINT "customer_referrals_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
ALTER TABLE public."customer_security_events" ADD CONSTRAINT "customer_security_events_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."customer_security_events" ADD CONSTRAINT "customer_security_events_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."customer_vip_tags" ADD CONSTRAINT "customer_vip_tags_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."customer_vip_tags" ADD CONSTRAINT "customer_vip_tags_user_id_fkey" FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_reviewer_id_fkey" FOREIGN KEY (reviewer_id) REFERENCES auth.users(id);
ALTER TABLE public."deposit_requests" ADD CONSTRAINT "deposit_requests_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."leo_manual_order_events" ADD CONSTRAINT "leo_manual_order_events_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES auth.users(id);
ALTER TABLE public."leo_manual_order_events" ADD CONSTRAINT "leo_manual_order_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES leo_manual_orders(id) ON DELETE CASCADE;
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES loyalty_coupons(id) ON DELETE RESTRICT;
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_product_code_fkey" FOREIGN KEY (product_code) REFERENCES leo_manual_products(product_code);
ALTER TABLE public."leo_manual_orders" ADD CONSTRAINT "leo_manual_orders_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE public."leo_manual_products" ADD CONSTRAINT "leo_manual_products_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES baro_manual_suppliers(id) ON DELETE SET NULL;
ALTER TABLE public."loyalty_coupons" ADD CONSTRAINT "loyalty_coupons_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_manual_order_id_fkey" FOREIGN KEY (manual_order_id) REFERENCES leo_manual_orders(id) ON DELETE SET NULL;
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;
ALTER TABLE public."loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE public."order_fulfillment" ADD CONSTRAINT "order_fulfillment_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."order_status_events" ADD CONSTRAINT "order_status_events_changed_by_fkey" FOREIGN KEY (changed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."order_status_events" ADD CONSTRAINT "order_status_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE public."orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE public."product_storefront_placements" ADD CONSTRAINT "product_storefront_placements_category_id_fkey" FOREIGN KEY (category_id) REFERENCES storefront_categories(id) ON DELETE RESTRICT;
ALTER TABLE public."product_storefront_placements" ADD CONSTRAINT "product_storefront_placements_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."product_storefront_placements" ADD CONSTRAINT "product_storefront_placements_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;
ALTER TABLE public."profiles" ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public."store_announcements" ADD CONSTRAINT "store_announcements_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES store_coupons(id) ON DELETE SET NULL;
ALTER TABLE public."store_campaigns" ADD CONSTRAINT "store_campaigns_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."store_coupons" ADD CONSTRAINT "store_coupons_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_pricing_updated_by_fkey" FOREIGN KEY (pricing_updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."store_settings" ADD CONSTRAINT "store_settings_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE public."storefront_categories" ADD CONSTRAINT "storefront_categories_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public."storefront_categories" ADD CONSTRAINT "storefront_categories_parent_id_fkey" FOREIGN KEY (parent_id) REFERENCES storefront_categories(id) ON DELETE RESTRICT;
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_product_id_fkey" FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;
ALTER TABLE public."supplier_products" ADD CONSTRAINT "supplier_products_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT;
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_baro_manual_order_id_fkey" FOREIGN KEY (baro_manual_order_id) REFERENCES leo_manual_orders(id) ON DELETE RESTRICT;
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_deposit_request_id_fkey" FOREIGN KEY (deposit_request_id) REFERENCES deposit_requests(id) ON DELETE RESTRICT;
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;
ALTER TABLE public."wallet_transactions" ADD CONSTRAINT "wallet_transactions_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_recipient_id_fkey" FOREIGN KEY (recipient_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."wallet_transfers" ADD CONSTRAINT "wallet_transfers_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES auth.users(id) ON DELETE RESTRICT;
ALTER TABLE public."wallets" ADD CONSTRAINT "wallets_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_deposit_request_id_fkey" FOREIGN KEY (deposit_request_id) REFERENCES deposit_requests(id) ON DELETE SET NULL;
ALTER TABLE "private"."baran_payment_events" ADD CONSTRAINT "baran_payment_events_intent_id_fkey" FOREIGN KEY (intent_id) REFERENCES private.baran_payment_intents(id) ON DELETE RESTRICT;
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_deposit_request_id_fkey" FOREIGN KEY (deposit_request_id) REFERENCES deposit_requests(id) ON DELETE RESTRICT;
ALTER TABLE "private"."baran_payment_intents" ADD CONSTRAINT "baran_payment_intents_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "private"."baran_payment_provider_controls" ADD CONSTRAINT "baran_payment_provider_controls_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE;
ALTER TABLE "private"."baran_supplier_api_configs" ADD CONSTRAINT "baran_supplier_api_configs_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "private"."baran_supplier_balance_snapshots" ADD CONSTRAINT "baran_supplier_balance_snapshots_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE CASCADE;
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL;
ALTER TABLE "private"."baran_supplier_events" ADD CONSTRAINT "baran_supplier_events_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "private"."baran_supplier_order_attempts" ADD CONSTRAINT "baran_supplier_order_attempts_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION private.baran_can_upload_support_attachment(p_ticket_id text, p_uploader_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when p_ticket_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then false
    when auth.uid() is distinct from p_uploader_id then false
    else
      exists (
        select 1 from public.customer_feedback f
        where f.id::text = p_ticket_id
          and f.feedback_type = 'support'
          and f.attachments_enabled = true
          and (f.user_id = p_uploader_id or public.admin_is_user(p_uploader_id))
      )
      and (
        select count(*) from storage.objects o
        where o.bucket_id = 'baran-support-attachments'
          and (storage.foldername(o.name))[1] = p_ticket_id
          and (storage.foldername(o.name))[2] = p_uploader_id::text
      ) < 3
  end;
$function$;
CREATE OR REPLACE FUNCTION private.baran_link_shamcash_event_after_event_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.provider_key <> 'sham_cash'
     or new.safe_details->>'transaction_id' is null
     or new.safe_details->>'transaction_id' !~ '^[0-9]{1,30}$'
     or coalesce(new.safe_details->>'direction','') <> 'incoming'
     or upper(coalesce(new.safe_details->>'currency','')) not in ('SYP','USD')
     or coalesce(new.safe_details->>'amount','') !~ '^[0-9]+([.][0-9]+)?$' then
    return new;
  end if;

  update private.baran_payment_events e
     set deposit_request_id = d.id
    from public.deposit_requests d
   where e.id = new.id
     and d.payment_method = 'sham_cash'
     and d.transfer_reference = new.safe_details->>'transaction_id'
     and d.currency = upper(new.safe_details->>'currency')
     and d.amount = (new.safe_details->>'amount')::numeric
     and d.request_source = 'customer';

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.baran_record_wallet_order_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.transaction_type = 'order_payment' and new.order_id is not null then
    insert into private.baran_payment_intents(
      order_id, provider_key, amount, currency, status, idempotency_key,
      provider_transaction_id, paid_at, metadata
    )
    values (
      new.order_id, 'wallet', abs(new.amount), new.currency, 'paid',
      'wallet-order:' || new.order_id::text,
      new.id::text, coalesce(new.created_at, now()),
      jsonb_build_object('source','wallet_transaction','wallet_transaction_id',new.id)
    )
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.baran_require_paid_order_before_fulfillment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment_status text;
begin
  if new.dispatch_state in ('queued','sending','awaiting_result','succeeded','failed','refunded') then
    select pi.status into v_payment_status
    from private.baran_payment_intents pi
    where pi.order_id = new.order_id
      and pi.provider_key in ('wallet','sham_cash','manual')
    order by case when pi.status='paid' then 0 when pi.status='refunded' then 1 else 2 end,
             pi.created_at desc
    limit 1;

    if v_payment_status is null or v_payment_status not in ('paid','refunded') then
      raise exception 'لا يمكن إرسال الطلب أو تحديث تنفيذ المورد قبل وجود إثبات دفع موثوق.'
        using errcode='55000';
    end if;
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION private.run_baran_monitor()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_orders_stale bigint := 0;
  v_deposits_stale bigint := 0;
  v_tickets_open bigint := 0;
  v_orders_missing_cost bigint := 0;
  v_rejected_orders_24h bigint := 0;
  v_result jsonb;
  v_admin_id uuid;
  v_alert_summary text;
begin
  select count(*) into v_orders_stale
  from public.orders
  where lower(coalesce(status,'')) in ('pending','processing','awaiting_supplier')
    and created_at < now() - interval '30 minutes';

  select count(*) into v_deposits_stale
  from public.deposit_requests
  where lower(coalesce(status,'')) = 'pending'
    and created_at < now() - interval '30 minutes';

  select count(*) into v_tickets_open
  from public.customer_feedback
  where lower(coalesce(status,'')) in ('pending','open','in_progress','new');

  select count(*) into v_orders_missing_cost
  from public.orders o
  left join public.order_fulfillment f on f.order_id=o.id
  where lower(coalesce(o.status,'')) in ('pending','processing','awaiting_supplier')
    and (f.order_id is null or f.supplier_total_cost is null
      or f.supplier_cost_currency is null or f.supplier_cost_exchange_rate is null);

  select count(*) into v_rejected_orders_24h
  from public.orders
  where lower(coalesce(status,'')) in ('rejected','failed')
    and created_at >= now() - interval '24 hours';

  v_result := jsonb_build_object(
    'checked_at', now(),
    'stale_orders_over_30m', v_orders_stale,
    'stale_deposits_over_30m', v_deposits_stale,
    'open_support_tickets', v_tickets_open,
    'open_orders_missing_supplier_cost', v_orders_missing_cost,
    'rejected_orders_last_24h', v_rejected_orders_24h,
    'mode', 'read_only'
  );

  insert into private.baran_monitor_runs(result) values (v_result);

  if v_orders_stale > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'stale_orders','warning','يوجد طلبات معلّقة أو قيد المعالجة منذ أكثر من 30 دقيقة',
      jsonb_build_object('count',v_orders_stale)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_orders' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_orders_stale)
      where issue_code='stale_orders' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_orders' and resolved_at is null;
  end if;

  if v_deposits_stale > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'stale_deposits','warning','يوجد طلبات إيداع معلّقة منذ أكثر من 30 دقيقة',
      jsonb_build_object('count',v_deposits_stale)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='stale_deposits' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_deposits_stale)
      where issue_code='stale_deposits' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='stale_deposits' and resolved_at is null;
  end if;

  if v_tickets_open > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'open_support_tickets','info','توجد تذاكر دعم تحتاج متابعة',
      jsonb_build_object('count',v_tickets_open)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='open_support_tickets' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_tickets_open)
      where issue_code='open_support_tickets' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='open_support_tickets' and resolved_at is null;
  end if;

  if v_orders_missing_cost > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'orders_missing_supplier_cost','warning','يوجد طلبات مفتوحة بدون تكلفة مورد مكتملة',
      jsonb_build_object('count',v_orders_missing_cost)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='orders_missing_supplier_cost' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_orders_missing_cost)
      where issue_code='orders_missing_supplier_cost' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='orders_missing_supplier_cost' and resolved_at is null;
  end if;

  if v_rejected_orders_24h > 0 then
    insert into private.baran_monitor_alerts(issue_code,severity,message,details)
    select 'rejected_orders_24h','info','تم رفض أو فشل بعض الطلبات خلال آخر 24 ساعة',
      jsonb_build_object('count',v_rejected_orders_24h)
    where not exists (select 1 from private.baran_monitor_alerts
      where issue_code='rejected_orders_24h' and resolved_at is null
      and last_seen_at > now() - interval '1 hour');
    update private.baran_monitor_alerts
      set last_seen_at=now(), occurrences=occurrences+1,
          details=jsonb_build_object('count',v_rejected_orders_24h)
      where issue_code='rejected_orders_24h' and resolved_at is null;
  else
    update private.baran_monitor_alerts set resolved_at=now()
    where issue_code='rejected_orders_24h' and resolved_at is null;
  end if;

  select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;
  select string_agg(message || ' (' || coalesce(details->>'count','0') || ')', '؛ ')
    into v_alert_summary
  from private.baran_monitor_alerts where resolved_at is null;

  if v_admin_id is not null and v_alert_summary is not null
    and not exists (
      select 1 from public.baran_notifications
      where recipient_id=v_admin_id and audience='admin' and kind='admin_monitor'
        and created_at > now() - interval '1 hour'
    ) then
    insert into public.baran_notifications(recipient_id,audience,kind,title,body)
    values (v_admin_id,'admin','admin_monitor','تنبيه مراقبة Baran Game',
      left(v_alert_summary,500));
  end if;

  return v_result;
end;
$function$;
CREATE OR REPLACE FUNCTION private.run_baran_monitor_all()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_store jsonb;
  v_services jsonb;
begin
  v_store := private.run_baran_monitor();
  v_services := private.run_baran_service_health_monitor();
  return jsonb_build_object('store_monitor',v_store,'service_monitor',v_services);
end;
$function$;
CREATE OR REPLACE FUNCTION private.run_baran_service_health_monitor()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_metric record;
  v_issue_code text;
  v_alert_id bigint;
  v_admin_id uuid;
  v_alert_count integer := 0;
  v_service_rows jsonb := '[]'::jsonb;
  v_result jsonb;
  v_now timestamptz := clock_timestamp();
  v_direct_configs integer := 0;
begin
  select count(*)::integer into v_direct_configs
  from private.baran_supplier_api_configs c
  where c.integration_enabled = true
    and c.health_path is not null
    and btrim(c.health_path) <> '';

  for v_metric in
    with observed as (
      select
        a.supplier_id,
        coalesce(s.name,'مورد غير معروف') as supplier_name,
        o.product_code,
        'supplier_api'::text as source_system,
        1::integer as attempts,
        (a.attempt_status in ('failed','unknown'))::integer as failures,
        (case when a.http_status=429 then 1 else 0 end)::integer as rate_limited,
        (case when a.http_status>=500 then 1 else 0 end)::integer as upstream_5xx,
        (case when a.error_code ilike '%TIMEOUT%' or a.error_code ilike '%NETWORK%' or a.error_code ilike '%CONNECTION%' then 1 else 0 end)::integer as connection_errors,
        case when a.completed_at is not null and a.completed_at>=a.started_at
          then extract(epoch from (a.completed_at-a.started_at))*1000 else null end as latency_ms,
        a.error_code as error_code
      from private.baran_supplier_order_attempts a
      join public.orders o on o.id=a.order_id
      left join public.suppliers s on s.id=a.supplier_id
      where a.started_at >= v_now-interval '10 minutes'

      union all

      select
        f.supplier_id,
        coalesce(s.name,'مورد غير محدد') as supplier_name,
        o.product_code,
        'order_status'::text as source_system,
        1,1,0,0,0,null::numeric,'ORDER_FAILED'::text
      from public.orders o
      left join public.order_fulfillment f on f.order_id=o.id
      left join public.suppliers s on s.id=f.supplier_id
      where lower(coalesce(o.status,'')) in ('failed','rejected')
        and o.created_at >= v_now-interval '10 minutes'
        and not exists (
          select 1 from private.baran_supplier_order_attempts a where a.order_id=o.id
        )

      union all

      select
        m.supplier_id_snapshot,
        coalesce(ms.name,'مورد يدوي غير محدد') as supplier_name,
        m.product_code,
        'manual_order'::text as source_system,
        1,1,0,0,0,null::numeric,'MANUAL_ORDER_FAILED'::text
      from public.leo_manual_orders m
      left join public.baro_manual_suppliers ms on ms.id=m.supplier_id_snapshot
      where lower(coalesce(m.status,''))='failed'
        and m.updated_at >= v_now-interval '10 minutes'

      union all

      select
        e.supplier_id,
        coalesce(s.name,'مورد غير معروف') as supplier_name,
        o.product_code,
        'supplier_event'::text as source_system,
        1,1,0,0,0,null::numeric,'SUPPLIER_ERROR_EVENT'::text
      from private.baran_supplier_events e
      join public.orders o on o.id=e.order_id
      left join public.suppliers s on s.id=e.supplier_id
      where e.created_at >= v_now-interval '10 minutes'
        and (e.event_type='error' or e.severity in ('error','critical'))
        and not exists (
          select 1 from private.baran_supplier_order_attempts a where a.order_id=e.order_id
        )
        and lower(coalesce(o.status,'')) not in ('failed','rejected')
    )
    select
      supplier_id,
      supplier_name,
      product_code,
      source_system,
      count(*)::integer as attempts,
      sum(failures)::integer as failures,
      sum(rate_limited)::integer as rate_limited,
      sum(upstream_5xx)::integer as upstream_5xx,
      sum(connection_errors)::integer as connection_errors,
      round(avg(latency_ms))::integer as avg_latency_ms,
      max(error_code) as last_error_code
    from observed
    group by supplier_id,supplier_name,product_code,source_system
    order by sum(failures) desc,count(*) desc
  loop
    v_issue_code := 'supplier_degraded_' ||
      coalesce(replace(v_metric.supplier_id::text,'-',''),'unknown') || '_' ||
      left(md5(coalesce(v_metric.product_code,'unknown')||':'||v_metric.source_system),8);

    v_service_rows := v_service_rows || jsonb_build_array(jsonb_build_object(
      'supplier_id',v_metric.supplier_id,
      'supplier_name',v_metric.supplier_name,
      'product_code',v_metric.product_code,
      'source_system',v_metric.source_system,
      'attempts_10m',v_metric.attempts,
      'failures_10m',v_metric.failures,
      'failure_rate_percent',case when v_metric.attempts>0
        then round((v_metric.failures::numeric/v_metric.attempts::numeric)*100,1) else 0 end,
      'rate_limited_10m',v_metric.rate_limited,
      'upstream_5xx_10m',v_metric.upstream_5xx,
      'connection_errors_10m',v_metric.connection_errors,
      'avg_latency_ms',v_metric.avg_latency_ms,
      'last_error_code',v_metric.last_error_code
    ));

    if v_metric.attempts>=3 and (
      v_metric.failures>=3 or
      (v_metric.attempts>=4 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.5) or
      v_metric.rate_limited>=2 or v_metric.upstream_5xx>=2 or v_metric.connection_errors>=2
    ) then
      v_alert_count:=v_alert_count+1;
      select a.id into v_alert_id
      from private.baran_monitor_alerts a
      where a.issue_code=v_issue_code and a.resolved_at is null
      order by a.id desc limit 1;

      if v_alert_id is null then
        insert into private.baran_monitor_alerts(issue_code,severity,message,details,first_seen_at,last_seen_at,occurrences)
        values (
          v_issue_code,
          case when v_metric.attempts>=5 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.8
            then 'critical' else 'warning' end,
          'اشتباه بخلل في خدمة شحن أو مورد',
          jsonb_build_object(
            'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
            'product_code',v_metric.product_code,'source_system',v_metric.source_system,
            'attempts',v_metric.attempts,'failures',v_metric.failures,
            'failure_rate_percent',round((v_metric.failures::numeric/greatest(v_metric.attempts,1))*100,1),
            'rate_limited',v_metric.rate_limited,'upstream_5xx',v_metric.upstream_5xx,
            'connection_errors',v_metric.connection_errors,'avg_latency_ms',v_metric.avg_latency_ms,
            'last_error_code',v_metric.last_error_code,'window_minutes',10
          ),
          v_now,v_now,1
        );
        select user_id into v_admin_id from public.admin_users order by created_at asc limit 1;
        if v_admin_id is not null then
          insert into public.baran_notifications(recipient_id,audience,kind,title,body,entity_type)
          values (
            v_admin_id,'admin','admin_monitor','تنبيه خلل محتمل بخدمة الشحن',
            left('المورد: '||v_metric.supplier_name||' | المنتج: '||coalesce(v_metric.product_code,'غير محدد')||
              ' | الفشل: '||v_metric.failures||' من '||v_metric.attempts||
              ' خلال 10 دقائق. راجع مركز مراقبة الخدمات.',500),
            'supplier_service'
          );
        end if;
      else
        update private.baran_monitor_alerts
        set last_seen_at=v_now,occurrences=occurrences+1,
            severity=case when v_metric.attempts>=5 and v_metric.failures::numeric/v_metric.attempts::numeric>=0.8
              then 'critical' else 'warning' end,
            details=jsonb_build_object(
              'supplier_id',v_metric.supplier_id,'supplier_name',v_metric.supplier_name,
              'product_code',v_metric.product_code,'source_system',v_metric.source_system,
              'attempts',v_metric.attempts,'failures',v_metric.failures,
              'failure_rate_percent',round((v_metric.failures::numeric/greatest(v_metric.attempts,1))*100,1),
              'rate_limited',v_metric.rate_limited,'upstream_5xx',v_metric.upstream_5xx,
              'connection_errors',v_metric.connection_errors,'avg_latency_ms',v_metric.avg_latency_ms,
              'last_error_code',v_metric.last_error_code,'window_minutes',10
            )
        where id=v_alert_id;
      end if;
    else
      update private.baran_monitor_alerts set resolved_at=v_now
      where issue_code=v_issue_code and resolved_at is null;
    end if;
  end loop;

  v_result:=jsonb_build_object(
    'monitor_type','service_health',
    'checked_at',v_now,
    'window_minutes',10,
    'supplier_products_observed',jsonb_array_length(v_service_rows),
    'degraded_services',v_alert_count,
    'service_metrics',v_service_rows,
    'direct_health_checks_configured',v_direct_configs,
    'direct_health_checks_performed',0,
    'coverage_note',case when v_direct_configs=0
      then 'لا توجد واجهات فحص مباشر للموردين مهيأة؛ تتم المراقبة حالياً عبر محاولات الشحن الفعلية، حالات الطلبات، وأحداث الموردين المسجلة.'
      else 'تتم مراقبة محاولات الشحن والطلبات وأحداث الموردين؛ إعداد واجهة الفحص المباشر موجود لكنه غير منفذ ضمن هذا الفاحص.' end
  );
  insert into private.baran_monitor_runs(result,checked_at) values(v_result,v_now);
  return v_result;
end;
$function$;

ALTER TABLE "private"."baran_auto_support_secret" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON "private"."baran_auto_support_secret" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_auto_support_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON "private"."baran_auto_support_settings" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_homscard_balance_poll_replays" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."baran_monitor_alerts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON "private"."baran_monitor_alerts" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_monitor_runs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "deny_client_access" ON "private"."baran_monitor_runs" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_payment_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_payment_events_service_access" ON "private"."baran_payment_events" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);
ALTER TABLE "private"."baran_payment_intents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_payment_intents_service_access" ON "private"."baran_payment_intents" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);
ALTER TABLE "private"."baran_payment_provider_controls" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_payment_provider_controls_service_access" ON "private"."baran_payment_provider_controls" AS PERMISSIVE FOR ALL TO "service_role" USING (true) WITH CHECK (true);
ALTER TABLE "private"."baran_purchase_control_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."baran_purchase_controls" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "private"."baran_supplier_api_configs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_supplier_api_configs_deny_clients" ON "private"."baran_supplier_api_configs" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_supplier_balance_snapshots" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_supplier_balance_snapshots_deny_clients" ON "private"."baran_supplier_balance_snapshots" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_supplier_events" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_supplier_events_deny_clients" ON "private"."baran_supplier_events" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);
ALTER TABLE "private"."baran_supplier_order_attempts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "baran_supplier_order_attempts_deny_clients" ON "private"."baran_supplier_order_attempts" AS PERMISSIVE FOR ALL TO "anon", "authenticated" USING (false) WITH CHECK (false);

CREATE TRIGGER baran_link_shamcash_event_after_event_insert AFTER INSERT ON private.baran_payment_events FOR EACH ROW EXECUTE FUNCTION private.baran_link_shamcash_event_after_event_insert();

-- Private schema ACLs: service_role gets USAGE; no client schema access.
REVOKE ALL ON SCHEMA "baran_private" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA "baran_private" TO "service_role";
REVOKE ALL ON SCHEMA "private" FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA "private" TO "service_role";
REVOKE ALL ON TABLE "baran_private"."baran_guest_support_rate_limits" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_auto_support_secret" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_auto_support_settings" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_homscard_balance_poll_replays" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_monitor_alerts" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_monitor_runs" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_payment_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_payment_intents" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_payment_provider_controls" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_purchase_control_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_purchase_controls" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_supplier_api_configs" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_supplier_balance_snapshots" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_supplier_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE "private"."baran_supplier_order_attempts" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE "undefined"."baran_monitor_alerts_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE "undefined"."baran_monitor_runs_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE "undefined"."baran_purchase_control_events_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.baran_can_upload_support_attachment(text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.baran_link_shamcash_event_after_event_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.baran_record_wallet_order_payment() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.baran_require_paid_order_before_fulfillment() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.run_baran_monitor() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.run_baran_monitor_all() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.run_baran_service_health_monitor() FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE private.baran_monitor_alerts TO "service_role";
GRANT SELECT ON TABLE private.baran_monitor_runs TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE private.baran_payment_events TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE private.baran_payment_intents TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE private.baran_payment_provider_controls TO "service_role";
GRANT INSERT, SELECT ON TABLE private.baran_purchase_control_events TO "service_role";
GRANT INSERT, SELECT, UPDATE ON TABLE private.baran_purchase_controls TO "service_role";
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE private.baran_supplier_api_configs TO "service_role";
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE private.baran_supplier_balance_snapshots TO "service_role";
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE private.baran_supplier_events TO "service_role";
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE private.baran_supplier_order_attempts TO "service_role";
GRANT SELECT, USAGE ON SEQUENCE private.baran_purchase_control_events_id_seq TO "service_role";
GRANT EXECUTE ON FUNCTION private.baran_can_upload_support_attachment(text, uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION private.baran_link_shamcash_event_after_event_insert() TO PUBLIC;

CREATE TRIGGER baran_treasury_post_wallet_advance_settlement AFTER UPDATE OF settled_at ON admin_wallet_advances FOR EACH ROW WHEN (old.settled_at IS NULL AND new.settled_at IS NOT NULL) EXECUTE FUNCTION baran_post_wallet_advance_settlement_to_treasury();
CREATE TRIGGER baran_club_activation_immutable BEFORE UPDATE ON baran_club_controls FOR EACH ROW EXECUTE FUNCTION baran_club_keep_first_activation_immutable();
CREATE TRIGGER baran_push_notification_insert AFTER INSERT ON baran_notifications FOR EACH ROW EXECUTE FUNCTION baran_notify_push_on_insert();
CREATE TRIGGER block_banned_customer_support_messages BEFORE INSERT OR DELETE OR UPDATE ON baran_support_messages FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
CREATE TRIGGER baran_assign_ticket_code_before_insert BEFORE INSERT ON customer_feedback FOR EACH ROW EXECUTE FUNCTION baran_assign_ticket_code();
CREATE TRIGGER baran_auto_support_enqueue_ticket AFTER INSERT ON customer_feedback FOR EACH ROW EXECUTE FUNCTION baran_auto_support_enqueue();
CREATE TRIGGER baran_auto_support_requeue_on_message_update AFTER UPDATE OF message ON customer_feedback FOR EACH ROW EXECUTE FUNCTION baran_auto_support_requeue_on_message_update();
CREATE TRIGGER baran_notify_feedback_insert AFTER INSERT ON customer_feedback FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER baran_notify_feedback_update AFTER UPDATE OF status, admin_reply ON customer_feedback FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER block_banned_customer_feedback BEFORE INSERT OR DELETE OR UPDATE ON customer_feedback FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
CREATE TRIGGER customer_feedback_validate_review BEFORE INSERT ON customer_feedback FOR EACH ROW EXECUTE FUNCTION validate_customer_feedback();
CREATE TRIGGER baran_link_shamcash_event_after_deposit_insert AFTER INSERT ON deposit_requests FOR EACH ROW EXECUTE FUNCTION baran_link_shamcash_event_to_deposit_request();
CREATE TRIGGER baran_notify_deposit_insert AFTER INSERT ON deposit_requests FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER baran_notify_deposit_update AFTER UPDATE OF status ON deposit_requests FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER baran_treasury_post_verified_customer_deposit AFTER UPDATE OF status ON deposit_requests FOR EACH ROW WHEN (old.status IS DISTINCT FROM new.status) EXECUTE FUNCTION baran_post_verified_customer_deposit_to_treasury();
CREATE TRIGGER block_banned_customer_deposits BEFORE INSERT OR DELETE OR UPDATE ON deposit_requests FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
CREATE TRIGGER baro_coupon_completion_margin_guard BEFORE UPDATE OF status, supplier_cost_usd ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_coupon_completion_margin_guard();
CREATE TRIGGER baro_manual_award_loyalty_points AFTER INSERT OR UPDATE OF status, payment_status, supplier_cost_usd, customer_price_usd, customer_price_syp, payment_exchange_rate_snapshot ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_award_manual_order_loyalty_points();
CREATE TRIGGER baro_manual_capture_payment_fx_trigger BEFORE UPDATE OF payment_status ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_manual_capture_payment_fx();
CREATE TRIGGER baro_manual_order_finance_notification_trigger AFTER INSERT OR UPDATE OF status, payment_status, supplier_cost_usd ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_manual_post_finance_and_notify();
CREATE TRIGGER baro_manual_wallet_settlement_after_status AFTER UPDATE OF status ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_manual_wallet_settle_after_status();
CREATE TRIGGER baro_manual_wallet_settlement_guard BEFORE UPDATE OF status ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_manual_wallet_settlement_guard();
CREATE TRIGGER baro_release_coupon_on_failed_order AFTER UPDATE OF status ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION baro_release_coupon_on_failed_baro_order();
CREATE TRIGGER block_banned_customer_baro_orders BEFORE INSERT OR DELETE OR UPDATE ON leo_manual_orders FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
CREATE TRIGGER baro_manual_product_price_history_trigger AFTER UPDATE ON leo_manual_products FOR EACH ROW EXECUTE FUNCTION baro_manual_capture_price_history();
CREATE TRIGGER baran_require_paid_order_before_fulfillment BEFORE INSERT OR UPDATE OF dispatch_state ON order_fulfillment FOR EACH ROW EXECUTE FUNCTION private.baran_require_paid_order_before_fulfillment();
CREATE TRIGGER baran_award_order_loyalty_points AFTER UPDATE OF status ON orders FOR EACH ROW WHEN (new.status = 'completed'::text AND old.status IS DISTINCT FROM new.status) EXECUTE FUNCTION baran_award_order_loyalty_points();
CREATE TRIGGER baran_notify_order_insert AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER baran_notify_order_update AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION baran_emit_notifications();
CREATE TRIGGER baran_order_initial_timeline AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION baran_record_order_created_event();
CREATE TRIGGER baran_sync_completed_order_finance BEFORE UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION baran_sync_completed_order_finance();
CREATE TRIGGER block_banned_customer_orders BEFORE INSERT OR DELETE OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
CREATE TRIGGER orders_set_price_snapshot BEFORE INSERT ON orders FOR EACH ROW EXECUTE FUNCTION set_order_price_snapshot();
CREATE TRIGGER trg_notify_admin_order_failed AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION notify_admin_order_failed();
CREATE TRIGGER trg_qualify_customer_referral AFTER UPDATE OF status ON orders FOR EACH ROW EXECUTE FUNCTION qualify_customer_referral_on_first_completed_order();
CREATE TRIGGER a_reprice_homscard_product_on_margin_change BEFORE UPDATE OF markup_percent ON products FOR EACH ROW EXECUTE FUNCTION reprice_homscard_product_on_margin_change();
CREATE TRIGGER products_price_homscard_on_insert AFTER INSERT ON products FOR EACH ROW EXECUTE FUNCTION price_new_homscard_product_on_insert();
CREATE TRIGGER set_product_price_syp_new_currency BEFORE INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_product_price_syp_new_currency();
CREATE TRIGGER trg_notify_admin_customer_registered AFTER INSERT ON profiles FOR EACH ROW EXECUTE FUNCTION notify_admin_customer_registered();
CREATE TRIGGER trg_register_customer_referral AFTER INSERT ON profiles FOR EACH ROW EXECUTE FUNCTION register_customer_referral();
CREATE TRIGGER store_settings_sync_default_product_markup AFTER UPDATE OF product_markup_percent ON store_settings FOR EACH ROW WHEN (old.product_markup_percent IS DISTINCT FROM new.product_markup_percent) EXECUTE FUNCTION sync_default_product_markup();
CREATE TRIGGER store_settings_sync_homscard_syp_price_floor AFTER UPDATE OF market_exchange_rate, fx_buffer_percent ON store_settings FOR EACH ROW EXECUTE FUNCTION sync_homscard_product_syp_price_floor();
CREATE TRIGGER store_settings_sync_product_prices AFTER UPDATE OF market_exchange_rate ON store_settings FOR EACH ROW WHEN (old.market_exchange_rate IS DISTINCT FROM new.market_exchange_rate) EXECUTE FUNCTION sync_product_syp_prices();
CREATE TRIGGER supplier_products_sync_homscard_usd_price AFTER INSERT OR UPDATE OF unit_cost, currency, is_preferred, supplier_id, product_id ON supplier_products FOR EACH ROW EXECUTE FUNCTION sync_homscard_product_usd_price();
CREATE TRIGGER baran_treasury_allocate_baro_wallet_charge AFTER INSERT ON wallet_transactions FOR EACH ROW EXECUTE FUNCTION baran_allocate_baro_wallet_charge_to_treasury();
CREATE TRIGGER baran_wallet_order_payment_record AFTER INSERT ON wallet_transactions FOR EACH ROW EXECUTE FUNCTION private.baran_record_wallet_order_payment();
CREATE TRIGGER wallet_transactions_link_deposit_request BEFORE INSERT ON wallet_transactions FOR EACH ROW EXECUTE FUNCTION link_wallet_transaction_to_deposit_request();
CREATE TRIGGER block_banned_customer_wallets BEFORE INSERT OR DELETE OR UPDATE ON wallets FOR EACH ROW EXECUTE FUNCTION block_banned_customer_writes();
ALTER TABLE public."leo_manual_orders" DISABLE TRIGGER "baro_coupon_completion_margin_guard";
ALTER TABLE public."leo_manual_orders" DISABLE TRIGGER "baro_manual_award_loyalty_points";
ALTER TABLE public."leo_manual_orders" DISABLE TRIGGER "baro_release_coupon_on_failed_order";
ALTER TABLE public."orders" DISABLE TRIGGER "baran_award_order_loyalty_points";

-- Exact production ACL reconstruction (owner remains postgres; public schema owner remains pg_database_owner).
REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated, postgres, service_role;
GRANT USAGE ON SCHEMA public TO PUBLIC, anon, authenticated, postgres, service_role;
REVOKE ALL ON TABLE public."account_recovery_audit" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."admin_audit_log" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."admin_finance_entries" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."admin_treasury_entries" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."admin_users" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."admin_wallet_advances" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."ai_usage_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_admin_chat_presence" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_admin_memory" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_admin_work_plan" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_auto_support_queue" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_club_controls" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_customer_chat_presence" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_direct_conversations" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_direct_messages" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_guest_support_messages" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_guest_support_tickets" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_audit_items" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_audit_runs" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_catalog_cache" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_catalog_change_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_catalog_sync_runs" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_homscard_import_registry" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_notification_preferences" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_notifications" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_push_delivery_logs" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_push_subscriptions" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_staff_roles" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_support_messages" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baran_visitor_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_backup_snapshots" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_external_sales" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_finance_entries" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_product_price_history" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_settings" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_supplier_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_supplier_products" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_suppliers" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_manual_wallet_holds" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."baro_staff_permissions" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."coupon_redemptions" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_account_controls" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_admin_notes" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_auth_attempts" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_feedback" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_loyalty" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_presence" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_referrals" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_security_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."customer_vip_tags" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."deposit_requests" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."fx_rate_snapshots" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."fx_rate_state" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."leo_manual_order_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."leo_manual_orders" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."leo_manual_products" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."loyalty_coupons" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."loyalty_tiers" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."loyalty_transactions" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."order_fulfillment" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."order_status_events" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."orders" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."product_storefront_placements" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."products" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."profiles" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."store_announcements" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."store_campaigns" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."store_coupons" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."store_settings" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."storefront_categories" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."supplier_products" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."suppliers" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."wallet_transactions" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."wallet_transfers" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public."wallets" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public."baran_auto_support_queue_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public."baran_homscard_catalog_change_events_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public."baran_member_number_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public."baran_visitor_events_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public."fx_rate_snapshots_id_seq" FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_adjust_loyalty(uuid, uuid, bigint, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_customer_directory_totals(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_delete_support_ticket(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_finance_add(uuid, text, text, text, numeric, integer, numeric, numeric, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_finance_data(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_finance_product_report(uuid, integer, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_is_user(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_monitor_snapshot(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_review_deposit(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_set_baran_club_controls(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_treasury_add(uuid, text, text, numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_treasury_data(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_customer_feedback(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_order_status(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_pricing_policy(uuid, numeric, numeric, numeric) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.admin_update_work_plan_status(uuid, text, text, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_announcement_action(uuid, text, uuid, text, text, text, timestamp with time zone) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_catalog_readiness() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_prepare_homscard_integration(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_promotions(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_record_manual_fulfillment(uuid, uuid, text, text, text, numeric, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_save_supplier_api_config(uuid, uuid, text, text, text, text, text, text, text, text, text, numeric, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_set_freefire_launch(boolean, uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_shamcash_control_data(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_storefront_manager(text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_supplier_integration_data(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_supplier_simulation(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_wallet_advance_settle(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_admin_wallet_advance(uuid, numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_allocate_baro_wallet_charge_to_treasury() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_assign_ticket_code() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_auto_support_check_secret(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_auto_support_enqueue() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_auto_support_is_enabled() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_auto_support_requeue_on_message_update() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_award_order_loyalty_points() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_claim_push_delivery(uuid, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_club_keep_first_activation_immutable() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(uuid, text, integer, text, text, uuid, numeric) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_create_homscard_selected_order(uuid, text, integer, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_create_wallet_order(text, integer, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_emit_notifications() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_find_transfer_recipient(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_get_homscard_reconcile_attempt(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_get_shamcash_control() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_admin_monitor_snapshot() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_balance_poll_claim() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_purchase_control_status(text[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_selected_purchase_allows(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_homscard_set_import_admin_state(uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_import_homscard_catalog(uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_link_shamcash_event_to_deposit_request() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_mark_notification_read(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_notify_push_on_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_order_preflight(uuid, text, integer, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_owner_wallet_gateway(uuid, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_post_verified_customer_deposit_to_treasury() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_post_wallet_advance_settlement_to_treasury() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_process_verified_shamcash_deposit(uuid, numeric, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_purchase_control_allows(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_purchase_controls_snapshot() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_receive_shamcash_webhook(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_record_login_failure(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_record_order_created_event() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_refund_failed_supplier_order_authorized(uuid, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_refund_failed_supplier_order(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_set_purchase_control(text, text, boolean, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_find_user_internal(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_find_user(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_list_internal(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_list() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_set_moderator_internal(uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_staff_set_moderator(text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_submit_owner_funding_request(numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_commit_balance_poll_success(uuid, text, numeric, text, integer, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_finalize_order(uuid, text, text, numeric, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_prepare_order(uuid, numeric) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_prepare_order(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_record_balance_failure(uuid, text, integer, text, integer, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_record_balance(uuid, numeric, text, jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_supplier_record_health_check(uuid, boolean, integer, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_sync_completed_order_finance() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_system_approve_verified_shamcash_deposit(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_transfer_wallet(uuid, uuid, numeric, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_verify_fx_cron_secret(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_verify_homscard_balance_signature(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_verify_homscard_catalog_signature(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_verify_homscard_reconcile_signature(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_verify_syrimarket_cron_secret(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baran_wallet_transfer_owner() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_award_manual_order_loyalty_points() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_coupon_completion_margin_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_add_supplier_event_atomic(uuid, uuid, uuid, text, smallint, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_capture_payment_fx() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_capture_price_history() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_backup_snapshot() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_customer_order_intake(uuid, text, text, integer, text, uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_customer_order_on_completion(uuid, text, text, integer, text, uuid, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_customer_order_with_coupon(uuid, text, text, integer, text, uuid, boolean, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_customer_order_without_global_gate(uuid, text, text, integer, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_create_customer_order(uuid, text, text, integer, text, uuid, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_external_sale_create_atomic(uuid, text, text, text, uuid, numeric, text, numeric, numeric, text, numeric, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_finance_entry_atomic(uuid, uuid, text, text, numeric, text, numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_has_permission(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_order_admin_update_atomic(uuid, uuid, text, numeric, text, text, text, text, numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_order_admin_update_wallet_aware(uuid, uuid, text, numeric, text, text, text, text, numeric, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_post_finance_and_notify() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_product_configure_atomic(uuid, text, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_product_save_atomic(uuid, text, numeric, numeric, numeric, text, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_product_save_complete_atomic(uuid, text, numeric, numeric, numeric, text, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_product_update_atomic(uuid, text, numeric, numeric, numeric, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_set_enabled_atomic(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_settings_save_atomic(uuid, numeric, numeric, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_staff_permission_save_atomic(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_supplier_product_save_atomic(uuid, uuid, text, text, numeric, text, integer, boolean, boolean, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_wallet_settle_after_status() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_manual_wallet_settlement_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.baro_release_coupon_on_failed_baro_order() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.block_banned_customer_writes() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.capture_customer_auth_session() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.consume_guest_support_rate_limit(text, timestamp with time zone, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.customer_account_is_banned(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_my_baro_coupon_quote(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_my_loyalty_coupons() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_my_loyalty_reward_config() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.link_wallet_transaction_to_deposit_request() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.mark_baran_notifications_read(uuid[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_admin_customer_registered() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.notify_admin_order_failed() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.price_new_homscard_product_on_insert() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.qualify_customer_referral_on_first_completed_order() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.redeem_loyalty_coupon() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.register_customer_referral() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.reprice_homscard_product_on_margin_change() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_order_price_snapshot() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_product_price_syp_new_currency() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sync_default_product_markup() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sync_homscard_product_syp_price_floor() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sync_homscard_product_usd_price() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sync_product_syp_prices() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.validate_customer_feedback() FROM PUBLIC, anon, authenticated, service_role;
GRANT INSERT, SELECT ON TABLE public.account_recovery_audit TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_audit_log TO "service_role";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.admin_finance_entries TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.admin_treasury_entries TO "service_role";
GRANT SELECT ON TABLE public.admin_users TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.admin_users TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.admin_wallet_advances TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.ai_usage_events TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_admin_chat_presence TO "service_role";
GRANT INSERT, SELECT, UPDATE ON TABLE public.baran_admin_memory TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_admin_work_plan TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_auto_support_queue TO "service_role";
GRANT SELECT, UPDATE ON TABLE public.baran_club_controls TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_customer_chat_presence TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_direct_conversations TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_direct_messages TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_guest_support_messages TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_guest_support_tickets TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_homscard_audit_items TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_homscard_audit_runs TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_homscard_catalog_cache TO "service_role";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baran_homscard_catalog_change_events TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_homscard_catalog_sync_runs TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_homscard_import_registry TO "service_role";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_notification_preferences TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_notification_preferences TO "service_role";
GRANT SELECT ON TABLE public.baran_notifications TO "anon";
GRANT SELECT ON TABLE public.baran_notifications TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baran_notifications TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_push_delivery_logs TO "service_role";
GRANT DELETE, SELECT ON TABLE public.baran_push_subscriptions TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_push_subscriptions TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_staff_roles TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_support_messages TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baran_visitor_events TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.baro_manual_backup_snapshots TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baro_manual_external_sales TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baro_manual_finance_entries TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.baro_manual_product_price_history TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baro_manual_settings TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.baro_manual_supplier_events TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.baro_manual_supplier_products TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.baro_manual_suppliers TO "service_role";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.baro_manual_wallet_holds TO "service_role";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.baro_staff_permissions TO "service_role";
GRANT MAINTAIN ON TABLE public.coupon_redemptions TO "anon";
GRANT MAINTAIN ON TABLE public.coupon_redemptions TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.coupon_redemptions TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_account_controls TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_admin_notes TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_auth_attempts TO "service_role";
GRANT SELECT ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_feedback TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_loyalty TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_presence TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_referrals TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_security_events TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.customer_vip_tags TO "service_role";
GRANT INSERT, SELECT ON TABLE public.deposit_requests TO "authenticated";
GRANT INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.deposit_requests TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.fx_rate_snapshots TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.fx_rate_state TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.leo_manual_order_events TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.leo_manual_orders TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.leo_manual_products TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.loyalty_coupons TO "service_role";
GRANT MAINTAIN ON TABLE public.loyalty_tiers TO "anon";
GRANT MAINTAIN ON TABLE public.loyalty_tiers TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.loyalty_tiers TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.loyalty_transactions TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.order_fulfillment TO "service_role";
GRANT SELECT ON TABLE public.order_status_events TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.order_status_events TO "service_role";
GRANT SELECT ON TABLE public.orders TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.orders TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.product_storefront_placements TO "anon";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.product_storefront_placements TO "authenticated";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.product_storefront_placements TO "service_role";
GRANT SELECT ON TABLE public.products TO "anon";
GRANT SELECT ON TABLE public.products TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.products TO "service_role";
GRANT SELECT ON TABLE public.profiles TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.profiles TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.store_announcements TO "service_role";
GRANT MAINTAIN, SELECT ON TABLE public.store_campaigns TO "anon";
GRANT INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.store_campaigns TO "authenticated";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.store_campaigns TO "service_role";
GRANT MAINTAIN ON TABLE public.store_coupons TO "anon";
GRANT INSERT, MAINTAIN, SELECT, UPDATE ON TABLE public.store_coupons TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.store_coupons TO "service_role";
GRANT SELECT ON TABLE public.store_settings TO "anon";
GRANT SELECT ON TABLE public.store_settings TO "authenticated";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.store_settings TO "service_role";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.storefront_categories TO "anon";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.storefront_categories TO "authenticated";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.storefront_categories TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.supplier_products TO "service_role";
GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE public.suppliers TO "service_role";
GRANT SELECT ON TABLE public.wallet_transactions TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.wallet_transactions TO "service_role";
GRANT SELECT ON TABLE public.wallet_transfers TO "authenticated";
GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLE public.wallet_transfers TO "service_role";
GRANT SELECT ON TABLE public.wallets TO "authenticated";
GRANT MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE ON TABLE public.wallets TO "service_role";
GRANT UPDATE ("read_at") ON TABLE public.baran_notifications TO "authenticated";
GRANT UPDATE ("read_at") ON TABLE public.baran_notifications TO "service_role";
GRANT INSERT ("feedback_type") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("message") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("order_id") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("rating") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("status") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("subject") ON TABLE public.customer_feedback TO "authenticated";
GRANT INSERT ("user_id") ON TABLE public.customer_feedback TO "authenticated";
GRANT SELECT ("is_vip") ON TABLE public.customer_vip_tags TO "authenticated";
GRANT SELECT ("user_id") ON TABLE public.customer_vip_tags TO "authenticated";
GRANT UPDATE ("full_name") ON TABLE public.profiles TO "authenticated";
GRANT UPDATE ("phone") ON TABLE public.profiles TO "authenticated";
GRANT SELECT, USAGE ON SEQUENCE public.baran_auto_support_queue_id_seq TO "service_role";
GRANT SELECT, USAGE ON SEQUENCE public.baran_homscard_catalog_change_events_id_seq TO "service_role";
GRANT SELECT, USAGE ON SEQUENCE public.baran_member_number_seq TO "service_role";
GRANT SELECT, USAGE ON SEQUENCE public.baran_visitor_events_id_seq TO "service_role";
GRANT SELECT, USAGE ON SEQUENCE public.fx_rate_snapshots_id_seq TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_customer_directory_totals(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_delete_support_ticket(uuid, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_finance_add(uuid, text, text, text, numeric, integer, numeric, numeric, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_finance_data(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_finance_product_report(uuid, integer, integer) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_is_user(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_monitor_snapshot(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_review_deposit(uuid, text, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_set_baran_club_controls(uuid, boolean, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_treasury_add(uuid, text, text, numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_treasury_data(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_update_customer_feedback(uuid, uuid, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(uuid, uuid, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_update_pricing_policy(uuid, numeric, numeric, numeric) TO "service_role";
GRANT EXECUTE ON FUNCTION public.admin_update_work_plan_status(uuid, text, text, uuid, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_announcement_action(uuid, text, uuid, text, text, text, timestamp with time zone) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_catalog_readiness() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_prepare_homscard_integration(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_promotions(text, jsonb) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.baran_admin_record_manual_fulfillment(uuid, uuid, text, text, text, numeric, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_save_supplier_api_config(uuid, uuid, text, text, text, text, text, text, text, text, text, numeric, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_set_freefire_launch(boolean, uuid, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_shamcash_control_data(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_storefront_manager(text, jsonb) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.baran_admin_supplier_integration_data(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_supplier_simulation(uuid, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_wallet_advance_settle(uuid, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_admin_wallet_advance(uuid, numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_assign_ticket_code() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.baran_auto_support_check_secret(text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_auto_support_is_enabled() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_claim_push_delivery(uuid, uuid, integer) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_club_keep_first_activation_immutable() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(uuid, text, integer, text, text, uuid, numeric) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_create_homscard_selected_order(uuid, text, integer, text, text, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_create_wallet_order(text, integer, text, text, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_find_transfer_recipient(text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_get_homscard_reconcile_attempt(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_get_shamcash_control() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_homscard_admin_monitor_snapshot() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_homscard_balance_poll_claim() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_homscard_purchase_control_status(text[]) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_homscard_selected_purchase_allows(text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_homscard_set_import_admin_state(uuid, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_import_homscard_catalog(uuid, jsonb) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_mark_notification_read(uuid) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.baran_order_preflight(uuid, text, integer, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_owner_wallet_gateway(uuid, text, jsonb) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_process_verified_shamcash_deposit(uuid, numeric, text, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_purchase_control_allows(text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_purchase_controls_snapshot() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_receive_shamcash_webhook(jsonb) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_record_login_failure(text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_refund_failed_supplier_order_authorized(uuid, text, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_set_purchase_control(text, text, boolean, text, uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_staff_find_user_internal(uuid, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_staff_list_internal(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_staff_set_moderator_internal(uuid, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_submit_owner_funding_request(numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_commit_balance_poll_success(uuid, text, numeric, text, integer, jsonb) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_finalize_order(uuid, text, text, numeric, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_prepare_order(uuid, numeric) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_prepare_order(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_record_balance_failure(uuid, text, integer, text, integer, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_record_balance(uuid, numeric, text, jsonb) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_supplier_record_health_check(uuid, boolean, integer, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_system_approve_verified_shamcash_deposit(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_verify_fx_cron_secret(text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_balance_signature(text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_catalog_signature(text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_verify_homscard_reconcile_signature(text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baran_verify_syrimarket_cron_secret(text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_add_supplier_event_atomic(uuid, uuid, uuid, text, smallint, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_backup_snapshot() TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_customer_order_intake(uuid, text, text, integer, text, uuid, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_customer_order_on_completion(uuid, text, text, integer, text, uuid, boolean, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_customer_order_with_coupon(uuid, text, text, integer, text, uuid, boolean, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_customer_order_without_global_gate(uuid, text, text, integer, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_create_customer_order(uuid, text, text, integer, text, uuid, boolean, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_external_sale_create_atomic(uuid, text, text, text, uuid, numeric, text, numeric, numeric, text, numeric, text, text, text, text, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_finance_entry_atomic(uuid, uuid, text, text, numeric, text, numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_has_permission(uuid, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_order_admin_update_atomic(uuid, uuid, text, numeric, text, text, text, text, numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_order_admin_update_wallet_aware(uuid, uuid, text, numeric, text, text, text, text, numeric, text, text, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_product_configure_atomic(uuid, text, boolean, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_product_save_atomic(uuid, text, numeric, numeric, numeric, text, boolean, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_product_save_complete_atomic(uuid, text, numeric, numeric, numeric, text, boolean, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_product_update_atomic(uuid, text, numeric, numeric, numeric, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_set_enabled_atomic(uuid, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_settings_save_atomic(uuid, numeric, numeric, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_staff_permission_save_atomic(uuid, uuid, text, boolean) TO "service_role";
GRANT EXECUTE ON FUNCTION public.baro_manual_supplier_product_save_atomic(uuid, uuid, text, text, numeric, text, integer, boolean, boolean, text) TO "service_role";
GRANT EXECUTE ON FUNCTION public.consume_guest_support_rate_limit(text, timestamp with time zone, integer) TO "service_role";
GRANT EXECUTE ON FUNCTION public.customer_account_is_banned(uuid) TO "service_role";
GRANT EXECUTE ON FUNCTION public.link_wallet_transaction_to_deposit_request() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_baran_notifications_read(uuid[]) TO "authenticated";
GRANT EXECUTE ON FUNCTION public.price_new_homscard_product_on_insert() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.reprice_homscard_product_on_margin_change() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_product_price_syp_new_currency() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_default_product_markup() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_homscard_product_syp_price_floor() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.sync_homscard_product_usd_price() TO PUBLIC;

-- Reconstruct schema-scoped default privileges for both production object creators.
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated, postgres, service_role, supabase_admin;
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT SELECT, UPDATE, USAGE ON SEQUENCES TO "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA public GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLES TO "service_role";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT MAINTAIN, REFERENCES, TRIGGER, TRUNCATE ON TABLES TO "service_role";
