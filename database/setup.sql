-- GERADO por packages/db/scripts/build-schema.ts. Não editar este arquivo no repositório.
-- CONFIGURA O BANCO DE UMA LOJA NOVA DE UMA VEZ: estrutura e configuração inicial.
-- Rode uma única vez, em um banco VAZIO (psql ou o editor SQL do seu provedor).
-- Para outro cliente, edite a seção "configuração inicial", no fim, na sua cópia.

BEGIN;

-- ===== migration 0000_init =====
CREATE TYPE "public"."user_role" AS ENUM('customer', 'store_staff', 'store_admin', 'platform_admin');
CREATE TYPE "public"."coupon_type" AS ENUM('percent', 'fixed');
CREATE TYPE "public"."checkout_mode" AS ENUM('guest', 'authenticated');
CREATE TYPE "public"."order_status" AS ENUM('cart', 'pending', 'processing', 'paid', 'shipped', 'delivered', 'canceled');
CREATE TYPE "public"."payment_method" AS ENUM('pix', 'card', 'boleto');
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'paid', 'failed', 'refunded');
CREATE TYPE "public"."reservation_status" AS ENUM('active', 'consumed', 'released', 'expired');
CREATE TYPE "public"."stock_entry_type" AS ENUM('receipt', 'sale', 'return', 'adjustment', 'loss');
CREATE TYPE "public"."webhook_status" AS ENUM('received', 'processed', 'ignored', 'failed');
CREATE TABLE "addresses" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "addresses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint,
	"zip_code" char(8) NOT NULL,
	"street" text NOT NULL,
	"number" text NOT NULL,
	"complement" text,
	"district" text NOT NULL,
	"city" text NOT NULL,
	"state" char(2) NOT NULL,
	"country" char(2) DEFAULT 'BR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "addresses_zip_code_digits" CHECK ("addresses"."zip_code" ~ '^[0-9]{8}$')
);

CREATE TABLE "password_reset_tokens" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "password_reset_tokens_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_reset_tokens_tokenHash_unique" UNIQUE("token_hash")
);

CREATE TABLE "sessions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "sessions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"token_hash" text NOT NULL,
	"user_id" bigint NOT NULL,
	"ip_address" "inet",
	"user_agent" text,
	"expires_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_tokenHash_unique" UNIQUE("token_hash")
);

CREATE TABLE "users" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "users_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"cpf" char(11),
	"password_hash" text NOT NULL,
	"role" "user_role" DEFAULT 'customer' NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"email_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_cpf_unique" UNIQUE("cpf"),
	CONSTRAINT "users_cpf_digits" CHECK ("users"."cpf" ~ '^[0-9]{11}$'),
	CONSTRAINT "users_failed_login_attempts_positive" CHECK ("users"."failed_login_attempts" >= 0)
);

CREATE TABLE "categories" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "categories_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_slug_unique" UNIQUE("slug")
);

CREATE TABLE "favorites" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "favorites_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_user_product_unique" UNIQUE("user_id","product_id")
);

CREATE TABLE "product_images" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_images_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" bigint NOT NULL,
	"storage_key" text NOT NULL,
	"alt_text" text,
	"position" integer DEFAULT 0 NOT NULL,
	"is_cover" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_images_id_product_unique" UNIQUE("id","product_id")
);

CREATE TABLE "product_option_groups" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_option_groups_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" bigint NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_option_groups_product_name_unique" UNIQUE("product_id","name")
);

CREATE TABLE "product_option_values" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_option_values_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"group_id" bigint NOT NULL,
	"value" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_option_values_group_value_unique" UNIQUE("group_id","value")
);

CREATE TABLE "product_variant_images" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_variant_images_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"image_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variant_images_variant_image_unique" UNIQUE("variant_id","image_id")
);

CREATE TABLE "product_variants" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_variants_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" bigint NOT NULL,
	"sku" text NOT NULL,
	"option_values" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"price_cents" integer,
	"description" text,
	"specs" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_variants_sku_unique" UNIQUE("sku"),
	CONSTRAINT "product_variants_id_product_unique" UNIQUE("id","product_id"),
	CONSTRAINT "product_variants_product_options_unique" UNIQUE("product_id","option_values"),
	CONSTRAINT "product_variants_price_positive" CHECK ("product_variants"."price_cents" > 0)
);

CREATE TABLE "products" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "products_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"category_id" bigint NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"brand" text,
	"short_description" text,
	"description" text DEFAULT '' NOT NULL,
	"specs" jsonb,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"price_cents" integer NOT NULL,
	"compare_at_price_cents" integer,
	"pix_discount_bps" integer,
	"unit_symbol" text NOT NULL,
	"unit_scale" integer NOT NULL,
	"min_quantity" integer NOT NULL,
	"quantity_step" integer NOT NULL,
	"single_lot" boolean NOT NULL,
	"weight_grams_per_unit" integer NOT NULL,
	"package_length_cm" integer NOT NULL,
	"package_width_cm" integer NOT NULL,
	"package_height_mm_per_unit" integer NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_slug_unique" UNIQUE("slug"),
	CONSTRAINT "products_price_positive" CHECK ("products"."price_cents" > 0),
	CONSTRAINT "products_compare_at_above_price" CHECK ("products"."compare_at_price_cents" > "products"."price_cents"),
	CONSTRAINT "products_pix_discount_range" CHECK ("products"."pix_discount_bps" BETWEEN 0 AND 10000),
	CONSTRAINT "products_unit_positive" CHECK ("products"."unit_scale" > 0 AND "products"."min_quantity" > 0 AND "products"."quantity_step" > 0),
	CONSTRAINT "products_shipping_positive" CHECK ("products"."weight_grams_per_unit" > 0 AND "products"."package_length_cm" > 0 AND "products"."package_width_cm" > 0 AND "products"."package_height_mm_per_unit" > 0)
);

CREATE TABLE "coupons" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "coupons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"type" "coupon_type" NOT NULL,
	"percent_bps" integer,
	"amount_cents" integer,
	"min_order_cents" integer,
	"usage_limit" integer,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"valid_until" date,
	"restricted_user_id" bigint,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code"),
	CONSTRAINT "coupons_code_normalized" CHECK ("coupons"."code" = upper(btrim("coupons"."code")) AND char_length("coupons"."code") BETWEEN 1 AND 50),
	CONSTRAINT "coupons_value_matches_type" CHECK (("coupons"."type" = 'percent' AND "coupons"."percent_bps" IS NOT NULL AND "coupons"."percent_bps" BETWEEN 1 AND 10000 AND "coupons"."amount_cents" IS NULL)
        OR ("coupons"."type" = 'fixed' AND "coupons"."amount_cents" IS NOT NULL AND "coupons"."amount_cents" > 0 AND "coupons"."percent_bps" IS NULL)),
	CONSTRAINT "coupons_min_order_positive" CHECK ("coupons"."min_order_cents" >= 0),
	CONSTRAINT "coupons_usage_positive" CHECK ("coupons"."usage_limit" > 0 AND "coupons"."usage_count" >= 0)
);

CREATE TABLE "coupon_redemptions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "coupon_redemptions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"coupon_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupon_redemptions_coupon_order_unique" UNIQUE("coupon_id","order_id")
);

CREATE TABLE "order_items" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "order_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"variant_id" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price_cents" integer NOT NULL,
	"unit_scale" integer NOT NULL,
	"total_cents" integer GENERATED ALWAYS AS ((("unit_price_cents"::bigint * "quantity" + "unit_scale" / 2) / "unit_scale")::integer) STORED NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_items_order_variant_unique" UNIQUE("order_id","variant_id"),
	CONSTRAINT "order_items_quantity_positive" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_scale_positive" CHECK ("order_items"."unit_scale" > 0),
	CONSTRAINT "order_items_price_positive" CHECK ("order_items"."unit_price_cents" > 0)
);

CREATE TABLE "orders" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "orders_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint,
	"status" "order_status" DEFAULT 'cart' NOT NULL,
	"checkout_mode" "checkout_mode" DEFAULT 'guest' NOT NULL,
	"guest_token" uuid,
	"customer_name" text,
	"customer_email" text,
	"customer_phone" text,
	"customer_cpf" char(11),
	"address_id" bigint,
	"shipping_address" jsonb,
	"subtotal_cents" integer DEFAULT 0 NOT NULL,
	"coupon_discount_cents" integer DEFAULT 0 NOT NULL,
	"pix_discount_cents" integer DEFAULT 0 NOT NULL,
	"card_surcharge_cents" integer DEFAULT 0 NOT NULL,
	"shipping_cents" integer DEFAULT 0 NOT NULL,
	"total_cents" integer DEFAULT 0 NOT NULL,
	"coupon_id" bigint,
	"coupon_code" text,
	"shipping_method" text,
	"shipping_quote" jsonb,
	"tracking_code" text,
	"paid_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"canceled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_guestToken_unique" UNIQUE("guest_token"),
	CONSTRAINT "orders_has_owner" CHECK ("orders"."user_id" IS NOT NULL OR "orders"."guest_token" IS NOT NULL),
	CONSTRAINT "orders_amounts_positive" CHECK ("orders"."subtotal_cents" >= 0 AND "orders"."coupon_discount_cents" >= 0 AND "orders"."pix_discount_cents" >= 0 AND "orders"."card_surcharge_cents" >= 0 AND "orders"."shipping_cents" >= 0),
	CONSTRAINT "orders_discount_within_subtotal" CHECK ("orders"."coupon_discount_cents" + "orders"."pix_discount_cents" <= "orders"."subtotal_cents"),
	CONSTRAINT "orders_total_consistent" CHECK ("orders"."total_cents" = "orders"."subtotal_cents" - "orders"."coupon_discount_cents" - "orders"."pix_discount_cents" + "orders"."card_surcharge_cents" + "orders"."shipping_cents")
);

CREATE TABLE "payments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"provider" text DEFAULT 'mercado_pago' NOT NULL,
	"method" "payment_method" NOT NULL,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"amount_cents" integer NOT NULL,
	"installments" integer DEFAULT 1 NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"provider_payment_id" text,
	"provider_status" text,
	"provider_status_detail" text,
	"external_reference" text,
	"payload" jsonb,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "payments_amount_positive" CHECK ("payments"."amount_cents" > 0),
	CONSTRAINT "payments_installments_positive" CHECK ("payments"."installments" >= 1)
);

CREATE TABLE "reservations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "reservations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"stock_unit_id" bigint NOT NULL,
	"order_item_id" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"status" "reservation_status" DEFAULT 'active' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_quantity_positive" CHECK ("reservations"."quantity" > 0)
);

CREATE TABLE "stock_ledger" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_ledger_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"stock_unit_id" bigint NOT NULL,
	"entry_type" "stock_entry_type" NOT NULL,
	"quantity" integer NOT NULL,
	"order_item_id" bigint,
	"reservation_id" bigint,
	"reason" text,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_ledger_sign_matches_type" CHECK (("stock_ledger"."entry_type" IN ('receipt', 'return') AND "stock_ledger"."quantity" > 0)
        OR ("stock_ledger"."entry_type" IN ('sale', 'loss') AND "stock_ledger"."quantity" < 0)
        OR ("stock_ledger"."entry_type" = 'adjustment' AND "stock_ledger"."quantity" <> 0))
);

CREATE TABLE "stock_units" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_units_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"variant_id" bigint NOT NULL,
	"code" text NOT NULL,
	"lot_code" text,
	"location" text,
	"notes" text,
	"sellable" boolean DEFAULT true NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_units_code_unique" UNIQUE("code")
);

CREATE TABLE "audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"actor_user_id" bigint,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"data" jsonb,
	"ip_address" "inet",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "credentials" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "credentials_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"provider" text NOT NULL,
	"name" text NOT NULL,
	"ciphertext" text NOT NULL,
	"iv" text NOT NULL,
	"auth_tag" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credentials_provider_name_unique" UNIQUE("provider","name")
);

CREATE TABLE "store_settings" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "store_settings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_settings_key_unique" UNIQUE("key")
);

CREATE TABLE "webhook_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "webhook_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"provider" text NOT NULL,
	"event_key" text NOT NULL,
	"topic" text,
	"resource_id" text,
	"request_id" text,
	"signature_valid" boolean NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "webhook_status" DEFAULT 'received' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error" text,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_provider_event_unique" UNIQUE("provider","event_key"),
	CONSTRAINT "webhook_events_attempts_positive" CHECK ("webhook_events"."attempts" >= 0)
);

ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "favorites" ADD CONSTRAINT "favorites_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_option_groups" ADD CONSTRAINT "product_option_groups_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_option_values" ADD CONSTRAINT "product_option_values_group_id_product_option_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."product_option_groups"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_variant_images" ADD CONSTRAINT "product_variant_images_variant_fk" FOREIGN KEY ("variant_id","product_id") REFERENCES "public"."product_variants"("id","product_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_variant_images" ADD CONSTRAINT "product_variant_images_image_fk" FOREIGN KEY ("image_id","product_id") REFERENCES "public"."product_images"("id","product_id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_restricted_user_id_users_id_fk" FOREIGN KEY ("restricted_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_fk" FOREIGN KEY ("variant_id","product_id") REFERENCES "public"."product_variants"("id","product_id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE set null ON UPDATE no action;
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_stock_unit_id_stock_units_id_fk" FOREIGN KEY ("stock_unit_id") REFERENCES "public"."stock_units"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_stock_unit_id_stock_units_id_fk" FOREIGN KEY ("stock_unit_id") REFERENCES "public"."stock_units"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "stock_ledger" ADD CONSTRAINT "stock_ledger_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "stock_units" ADD CONSTRAINT "stock_units_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE restrict ON UPDATE no action;
CREATE INDEX "addresses_user_id_idx" ON "addresses" USING btree ("user_id");
CREATE INDEX "password_reset_tokens_user_id_idx" ON "password_reset_tokens" USING btree ("user_id");
CREATE INDEX "sessions_user_id_idx" ON "sessions" USING btree ("user_id");
CREATE INDEX "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" USING btree (lower("email"));
CREATE INDEX "favorites_product_id_idx" ON "favorites" USING btree ("product_id");
CREATE INDEX "product_images_product_position_idx" ON "product_images" USING btree ("product_id","position");
CREATE UNIQUE INDEX "product_images_one_cover" ON "product_images" USING btree ("product_id") WHERE "product_images"."is_cover";
CREATE INDEX "product_variant_images_image_id_idx" ON "product_variant_images" USING btree ("image_id");
CREATE INDEX "products_category_id_idx" ON "products" USING btree ("category_id");
CREATE INDEX "products_active_featured_idx" ON "products" USING btree ("active","featured");
CREATE INDEX "coupons_restricted_user_id_idx" ON "coupons" USING btree ("restricted_user_id");
CREATE INDEX "coupon_redemptions_coupon_user_idx" ON "coupon_redemptions" USING btree ("coupon_id","user_id");
CREATE INDEX "coupon_redemptions_order_id_idx" ON "coupon_redemptions" USING btree ("order_id");
CREATE INDEX "order_items_variant_id_idx" ON "order_items" USING btree ("variant_id");
CREATE INDEX "order_items_product_id_idx" ON "order_items" USING btree ("product_id");
CREATE INDEX "orders_user_id_idx" ON "orders" USING btree ("user_id");
CREATE INDEX "orders_status_created_at_idx" ON "orders" USING btree ("status","created_at");
CREATE INDEX "orders_customer_email_idx" ON "orders" USING btree ("customer_email");
CREATE UNIQUE INDEX "orders_one_cart_per_user" ON "orders" USING btree ("user_id") WHERE "orders"."status" = 'cart';
CREATE INDEX "payments_order_id_idx" ON "payments" USING btree ("order_id");
CREATE UNIQUE INDEX "payments_provider_payment_unique" ON "payments" USING btree ("provider","provider_payment_id") WHERE "payments"."provider_payment_id" IS NOT NULL;
CREATE INDEX "reservations_unit_active_idx" ON "reservations" USING btree ("stock_unit_id") WHERE "reservations"."status" = 'active';
CREATE INDEX "reservations_expiry_idx" ON "reservations" USING btree ("expires_at") WHERE "reservations"."status" = 'active';
CREATE INDEX "reservations_order_item_id_idx" ON "reservations" USING btree ("order_item_id");
CREATE UNIQUE INDEX "reservations_one_active_per_item_unit" ON "reservations" USING btree ("order_item_id","stock_unit_id") WHERE "reservations"."status" = 'active';
CREATE INDEX "stock_ledger_unit_idx" ON "stock_ledger" USING btree ("stock_unit_id");
CREATE INDEX "stock_ledger_order_item_id_idx" ON "stock_ledger" USING btree ("order_item_id");
CREATE UNIQUE INDEX "stock_ledger_reservation_entry_unique" ON "stock_ledger" USING btree ("reservation_id","entry_type") WHERE "stock_ledger"."reservation_id" IS NOT NULL;
CREATE INDEX "stock_units_variant_lot_code_idx" ON "stock_units" USING btree ("variant_id","lot_code");
CREATE INDEX "audit_log_entity_idx" ON "audit_log" USING btree ("entity_type","entity_id");
CREATE INDEX "audit_log_created_at_idx" ON "audit_log" USING btree ("created_at");
CREATE INDEX "webhook_events_status_idx" ON "webhook_events" USING btree ("status","created_at");

-- ===== migration 0001_rules =====
-- Regras que o Drizzle não expressa: updated_at, tabelas de somente inclusão,
-- estoque nunca negativo, reservas e visões de saldo.

CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DO $$
DECLARE
  t text;
BEGIN
  FOR t IN
    SELECT table_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'updated_at'
      AND table_name NOT IN ('stock_ledger', 'audit_log')
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t || '_set_updated_at', t
    );
  END LOOP;
END $$;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% é uma tabela de somente inclusão (% bloqueado)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation', CONSTRAINT = TG_TABLE_NAME || '_append_only';
END $$;

CREATE TRIGGER stock_ledger_append_only BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER stock_ledger_no_truncate BEFORE TRUNCATE ON stock_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();

-- Trava o lote com uma escrita real: serializa compras simultâneas em READ COMMITTED
-- e gera erro de serialização (em vez de venda dupla) em níveis mais altos.
-- Quem reservar vários lotes na mesma transação deve fazê-lo em ordem de id.
CREATE FUNCTION lock_stock_unit(p_unit bigint) RETURNS stock_units LANGUAGE plpgsql AS $$
DECLARE
  unit stock_units;
BEGIN
  UPDATE stock_units SET updated_at = now() WHERE id = p_unit RETURNING * INTO unit;
  RETURN unit;
END $$;

CREATE FUNCTION stock_unit_balance(p_unit bigint) RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(sum(quantity), 0)::bigint FROM stock_ledger WHERE stock_unit_id = p_unit;
$$;

CREATE FUNCTION stock_unit_reserved(p_unit bigint, p_ignore_reservation bigint) RETURNS bigint LANGUAGE sql VOLATILE AS $$
  SELECT coalesce(sum(quantity), 0)::bigint FROM reservations
  WHERE stock_unit_id = p_unit
    AND status = 'active'
    AND expires_at > clock_timestamp()
    AND id IS DISTINCT FROM p_ignore_reservation;
$$;

CREATE FUNCTION guard_stock_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  new_balance bigint;
BEGIN
  PERFORM lock_stock_unit(NEW.stock_unit_id);

  IF NEW.reservation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM reservations
    WHERE id = NEW.reservation_id AND stock_unit_id = NEW.stock_unit_id
  ) THEN
    RAISE EXCEPTION 'A reserva % não pertence ao lote %', NEW.reservation_id, NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_ledger_reservation_unit';
  END IF;

  new_balance := stock_unit_balance(NEW.stock_unit_id) + NEW.quantity;

  IF new_balance < 0 THEN
    RAISE EXCEPTION 'Estoque insuficiente no lote %', NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  -- Uma venda não pode consumir o que está reservado para outro pedido.
  -- Perdas e ajustes refletem o físico e por isso podem.
  IF NEW.entry_type = 'sale'
     AND new_balance < stock_unit_reserved(NEW.stock_unit_id, NEW.reservation_id) THEN
    RAISE EXCEPTION 'O lote % está reservado para outro pedido', NEW.stock_unit_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER stock_ledger_guard BEFORE INSERT ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION guard_stock_ledger();

CREATE FUNCTION guard_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  unit stock_units;
  available bigint;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'active' AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Reserva % já foi encerrada', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'reservations_closed';
  END IF;

  IF NEW.status <> 'active' THEN
    NEW.closed_at := coalesce(NEW.closed_at, now());
    RETURN NEW;
  END IF;

  IF NEW.expires_at <= clock_timestamp() THEN
    IF TG_OP = 'INSERT' THEN
      RAISE EXCEPTION 'A reserva precisa expirar no futuro'
        USING ERRCODE = 'check_violation', CONSTRAINT = 'reservations_expiry_future';
    END IF;
    RETURN NEW;
  END IF;

  unit := lock_stock_unit(NEW.stock_unit_id);

  IF unit.id IS NOT NULL AND NOT unit.sellable THEN
    RAISE EXCEPTION 'O lote % está bloqueado para venda', unit.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_unit_blocked';
  END IF;

  available := stock_unit_balance(NEW.stock_unit_id)
             - stock_unit_reserved(NEW.stock_unit_id, NEW.id);

  IF NEW.quantity > available THEN
    RAISE EXCEPTION 'Estoque insuficiente no lote %: % disponíveis, % pedidos',
      NEW.stock_unit_id, available, NEW.quantity
      USING ERRCODE = 'check_violation', CONSTRAINT = 'stock_insufficient';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER reservations_guard BEFORE INSERT OR UPDATE ON reservations
  FOR EACH ROW EXECUTE FUNCTION guard_reservation();

-- Chamada periodicamente pelo job de expiração.
CREATE FUNCTION release_expired_reservations() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  released integer;
BEGIN
  UPDATE reservations SET status = 'expired', closed_at = now()
  WHERE status = 'active' AND expires_at <= clock_timestamp();
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released;
END $$;

CREATE VIEW stock_unit_availability AS
SELECT
  u.id AS stock_unit_id,
  u.variant_id,
  u.code,
  u.lot_code,
  u.sellable,
  b.balance,
  r.reserved,
  CASE WHEN u.sellable THEN greatest(b.balance - r.reserved, 0) ELSE 0 END AS available
FROM stock_units u
CROSS JOIN LATERAL (
  SELECT coalesce(sum(quantity), 0)::integer AS balance
  FROM stock_ledger WHERE stock_unit_id = u.id
) b
CROSS JOIN LATERAL (
  SELECT coalesce(sum(quantity), 0)::integer AS reserved
  FROM reservations
  WHERE stock_unit_id = u.id AND status = 'active' AND expires_at > now()
) r;

-- largest_lot: maior quantidade que sai de um único lote.
CREATE VIEW variant_availability AS
SELECT
  v.id AS variant_id,
  coalesce(sum(a.available), 0)::integer AS available,
  coalesce(max(a.available), 0)::integer AS largest_lot
FROM product_variants v
LEFT JOIN stock_unit_availability a ON a.variant_id = v.id
GROUP BY v.id;

-- Produto novo herda a unidade padrão da loja (store_settings 'stock.unit') no
-- que não for informado. Mínimo, passo e lote único da loja só valem para
-- produtos na mesma escala.
CREATE FUNCTION fill_product_unit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  store jsonb;
  same boolean;
BEGIN
  SELECT value INTO store FROM store_settings WHERE key = 'stock.unit';
  NEW.unit_scale := coalesce(NEW.unit_scale, (store->>'scale')::integer, 1);
  same := NEW.unit_scale = coalesce((store->>'scale')::integer, 1);
  NEW.unit_symbol := coalesce(NEW.unit_symbol, CASE WHEN same THEN store->>'symbol' END, 'un');
  NEW.min_quantity := coalesce(NEW.min_quantity, CASE WHEN same THEN (store->>'min')::integer END, 1);
  NEW.quantity_step := coalesce(NEW.quantity_step, CASE WHEN same THEN (store->>'step')::integer END, 1);
  NEW.single_lot := coalesce(NEW.single_lot, CASE WHEN same THEN (store->>'singleLot')::boolean END, false);
  RETURN NEW;
END $$;

CREATE TRIGGER products_fill_unit BEFORE INSERT ON products
  FOR EACH ROW EXECUTE FUNCTION fill_product_unit();

-- Mudar a escala reinterpretaria quantidades já registradas.
CREATE FUNCTION guard_product_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM stock_ledger l
    JOIN stock_units u ON u.id = l.stock_unit_id
    JOIN product_variants v ON v.id = u.variant_id
    WHERE v.product_id = OLD.id
  ) OR EXISTS (SELECT 1 FROM order_items WHERE product_id = OLD.id) THEN
    RAISE EXCEPTION 'O produto % já tem estoque ou pedidos: a escala da unidade não pode mudar', OLD.id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'products_unit_scale_locked';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER products_guard_unit BEFORE UPDATE OF unit_scale ON products
  FOR EACH ROW WHEN (NEW.unit_scale IS DISTINCT FROM OLD.unit_scale)
  EXECUTE FUNCTION guard_product_unit();

CREATE FUNCTION fill_order_item_unit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.unit_scale IS NULL THEN
    SELECT unit_scale INTO NEW.unit_scale FROM products WHERE id = NEW.product_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER order_items_fill_unit BEFORE INSERT ON order_items
  FOR EACH ROW EXECUTE FUNCTION fill_order_item_unit();

-- ===== migration 0002_login_attempts =====
CREATE TABLE "login_attempts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "login_attempts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"user_id" bigint NOT NULL,
	"client" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "login_attempts_user_client_unique" UNIQUE("user_id","client")
);

ALTER TABLE "login_attempts" ADD CONSTRAINT "login_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;

-- ===== migration 0003_login_attempts_rules =====
-- O gatilho de updated_at foi criado em laço na migration de regras: tabela nova precisa do seu.
CREATE TRIGGER login_attempts_set_updated_at BEFORE UPDATE ON login_attempts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ===== migration 0004_order_analytics =====
ALTER TABLE "orders" ADD COLUMN "analytics_client_id" text;

-- ===== migration 0005_stock_alerts =====
CREATE TABLE "stock_alerts" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "stock_alerts_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"variant_id" bigint NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_alerts_variant_email_unique" UNIQUE("variant_id","email")
);

ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "stock_alerts_email_idx" ON "stock_alerts" USING btree ("email");

-- ===== migration 0006_search_and_alerts_rules =====
-- Busca tolerante a erro de digitação.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TRIGGER stock_alerts_set_updated_at BEFORE UPDATE ON stock_alerts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ===== migration 0007_aftersales =====
CREATE TYPE "public"."refund_status" AS ENUM('requested', 'done', 'failed');
CREATE TYPE "public"."return_kind" AS ENUM('return', 'exchange');
CREATE TYPE "public"."return_status" AS ENUM('requested', 'approved', 'rejected', 'received', 'finished');
CREATE TYPE "public"."review_status" AS ENUM('pending', 'approved', 'rejected');
CREATE TABLE "product_reviews" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "product_reviews_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"product_id" bigint NOT NULL,
	"order_id" bigint NOT NULL,
	"author_name" text NOT NULL,
	"rating" integer NOT NULL,
	"comment" text,
	"status" "review_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_reviews_order_product_unique" UNIQUE("order_id","product_id"),
	CONSTRAINT "product_reviews_rating_range" CHECK ("product_reviews"."rating" BETWEEN 1 AND 5)
);

CREATE TABLE "refunds" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "refunds_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"payment_id" bigint NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" "refund_status" DEFAULT 'requested' NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"actor_user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_idempotencyKey_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "refunds_amount_positive" CHECK ("refunds"."amount_cents" > 0)
);

CREATE TABLE "return_requests" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "return_requests_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"kind" "return_kind" NOT NULL,
	"reason" text NOT NULL,
	"status" "return_status" DEFAULT 'requested' NOT NULL,
	"store_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE "shipments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shipments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"order_id" bigint NOT NULL,
	"service_id" integer NOT NULL,
	"provider_id" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"tracking" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipments_orderId_unique" UNIQUE("order_id")
);

ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "product_reviews_product_idx" ON "product_reviews" USING btree ("product_id","status");
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("payment_id");
CREATE UNIQUE INDEX "return_requests_one_open_per_order" ON "return_requests" USING btree ("order_id") WHERE "return_requests"."status" IN ('requested', 'approved', 'received');
CREATE INDEX "return_requests_order_idx" ON "return_requests" USING btree ("order_id");

-- ===== migration 0008_aftersales_rules =====
CREATE TRIGGER product_reviews_set_updated_at BEFORE UPDATE ON product_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER return_requests_set_updated_at BEFORE UPDATE ON return_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER refunds_set_updated_at BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER shipments_set_updated_at BEFORE UPDATE ON shipments
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ===== migration 0009_totp =====
ALTER TABLE "users" ADD COLUMN "totp_secret" text;
ALTER TABLE "users" ADD COLUMN "totp_enabled_at" timestamp with time zone;
ALTER TABLE "users" ADD COLUMN "totp_last_step" integer;
ALTER TABLE "users" ADD COLUMN "totp_recovery" text[];

-- ===== migration 0010_revoke_public =====
-- Defesa em profundidade: se o banco for exposto por API (ex.: Supabase), os papéis
-- anônimos não leem nada. O papel dono das tabelas, usado pela loja, não é afetado.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
    END IF;
  END LOOP;
END $$;

-- ===== controle de migrations =====
CREATE SCHEMA drizzle;
CREATE TABLE drizzle.__drizzle_migrations (
  id serial PRIMARY KEY,
  hash text NOT NULL,
  created_at bigint
);
INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES
  ('2664a1dd55d0fbc048ad4b8a60f7bb888285c55d5ed9e8fed8ac9a508ed171b5', 1795714100374),
  ('f15f6c609c1a1826e62c25e0bcb142ca83beedf7e770da044486883766f9e142', 1795714110618),
  ('6e8e298c5c8fd5a74031116065d06b2cd71148ba933b4dcae315e8163b86080d', 1795733102992),
  ('910a723984715831f4fa3b9c06eb84beff9d21f08bd94239a59e696f97e87c4a', 1795733106274),
  ('029f3e7d187db24459e32f0bf1759a28bd11e7e483225041c6e9b9e651413a78', 1795734283829),
  ('78a720e49e8a706606c5bddc03194424130867858e29369a7e53c8030d454d2c', 1797394633530),
  ('31c9ac1e47aba1501fa3b61eb9fefa9f33c246628c74c6a07f1d91641e0867f0', 1797394637732),
  ('de59442cc9e594f3081f5ca42ec0189df7bc2a3ac43bd1c64d9ba6ca69298a0b', 1797396143622),
  ('6c8a96fd45cb34576826af91cb0d2c27c69d63e77d14dfe345eac4a8b1d41b28', 1797396148040),
  ('d0dcdaad72cb8ca03e84fe14c05369c8c97f1abcbb57cb772d009a7dd04a5656', 1797398049726),
  ('0289d98c6119fc404436f93f165c95ed95d02ebeb8dfc5ad820cd3c49b139aee', 1798436972788);

-- ===== fila de jobs (pg-boss) =====
SET LOCAL lock_timeout = 30000;
    SET LOCAL idle_in_transaction_session_timeout = 30000;
    SELECT pg_advisory_xact_lock(('x' || encode(sha224((current_database() || '.pgboss.pgboss')::bytea), 'hex'))::bit(64)::bigint);
CREATE SCHEMA IF NOT EXISTS pgboss;

    CREATE TYPE pgboss.job_state AS ENUM (
      'created',
      'retry',
      'active',
      'completed',
      'cancelled',
      'failed'
    )
  ;

    CREATE FUNCTION pgboss.job_now()
    RETURNS timestamp with time zone AS
    $$
      SELECT pg_catalog.now();
    $$
    LANGUAGE sql STABLE;
  ;

    CREATE TABLE pgboss.version (
      version int primary key,
      cron_on timestamp with time zone,
      bam_on timestamp with time zone,
      flow_on timestamp with time zone,
      reindex_on timestamp with time zone,
      monitor_backoff_on timestamp with time zone
    )
  ;

    CREATE TABLE pgboss.queue (
      name text NOT NULL,
      policy text NOT NULL,
      retry_limit int NOT NULL,
      retry_delay int NOT NULL,
      retry_backoff bool NOT NULL,
      retry_delay_max int,
      expire_seconds int NOT NULL,
      retention_seconds int NOT NULL,
      deletion_seconds int NOT NULL,
      dead_letter text REFERENCES pgboss.queue (name) CHECK (dead_letter IS DISTINCT FROM name),
      partition bool NOT NULL,
      table_name text NOT NULL,
      deferred_count int NOT NULL default 0,
      blocked_count int NOT NULL default 0,
      queued_count int NOT NULL default 0,
      ready_count int NOT NULL default 0,
      warning_queued int NOT NULL default 0,
      active_count int NOT NULL default 0,
      failed_count int NOT NULL default 0,
      total_count int NOT NULL default 0,
      retained_count int,
      retained_on timestamp with time zone,
      created_delta int NOT NULL default 0,
      completed_delta int NOT NULL default 0,
      failed_delta int NOT NULL default 0,
      delta_on timestamp with time zone,
      delta_seconds int,
      wait_bins int[],
      run_bins int[],
      ready_oldest_seconds int,
      ready_history int[] NOT NULL default '{}',
      heartbeat_seconds int,
      notify bool NOT NULL DEFAULT false,
      paused_on timestamp with time zone,
      singletons_active text[],
      monitor_claim_on timestamp with time zone,
      monitor_on timestamp with time zone,
      maintain_on timestamp with time zone,
      created_on timestamp with time zone not null default now(),
      updated_on timestamp with time zone not null default now(),
      PRIMARY KEY (name)
    )
  ;

    CREATE TABLE pgboss.schedule (
      name text REFERENCES pgboss.queue ON DELETE CASCADE,
      key text not null DEFAULT '',
      kind text not null DEFAULT 'cron' CHECK (kind IN ('cron', 'rrule')),
      cron text not null,
      timezone text DEFAULT 'UTC',
      data jsonb,
      options jsonb,
      created_on timestamp with time zone not null default now(),
      updated_on timestamp with time zone not null default now(),
      last_job_id uuid,
      sent_on timestamp with time zone,
      PRIMARY KEY (name, key)
    )
  ;

    CREATE TABLE pgboss.subscription (
      event text not null,
      name text not null REFERENCES pgboss.queue ON DELETE CASCADE,
      created_on timestamp with time zone not null default now(),
      updated_on timestamp with time zone not null default now(),
      PRIMARY KEY(event, name)
    )
  ;

    CREATE TABLE pgboss.bam (
      id uuid PRIMARY KEY default gen_random_uuid(),
      name text NOT NULL,
      version int NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      queue text,
      table_name text NOT NULL,
      command text NOT NULL,
      error text,
      created_on timestamp with time zone NOT NULL DEFAULT clock_timestamp(),
      started_on timestamp with time zone,
      completed_on timestamp with time zone
    )
  ;

    CREATE FUNCTION pgboss.job_table_format(command text, table_name text)
    RETURNS text AS
    $$
      SELECT format(
        regexp_replace(
          regexp_replace(command, '\.job\y', '.%1$I', 'g'),
          '\yjob_i(\d+)', '%1$s_i\1', 'g'
        ),
        table_name
      );
    $$
    LANGUAGE sql IMMUTABLE;
  ;

    CREATE FUNCTION pgboss.job_table_run(command text, tbl_name text DEFAULT NULL, queue_name text DEFAULT NULL)
    RETURNS VOID AS
    $$
    DECLARE
      tbl RECORD;
    BEGIN
      IF queue_name IS NOT NULL THEN
        SELECT table_name INTO tbl_name FROM pgboss.queue WHERE name = queue_name;
      END IF;

      IF tbl_name IS NOT NULL THEN
        EXECUTE pgboss.job_table_format(command, tbl_name);
        RETURN;
      END IF;

      EXECUTE pgboss.job_table_format(command, 'job_common');

      FOR tbl IN SELECT table_name FROM pgboss.queue WHERE partition = true
      LOOP
        EXECUTE pgboss.job_table_format(command, tbl.table_name);
      END LOOP;
    END;
    $$
    LANGUAGE plpgsql;
  ;

    CREATE FUNCTION pgboss.job_table_run_async(command_name text, version int, command text, tbl_name text DEFAULT NULL, queue_name text DEFAULT NULL)
    RETURNS VOID AS
    $$
    BEGIN
      IF queue_name IS NOT NULL THEN
        SELECT table_name INTO tbl_name FROM pgboss.queue WHERE name = queue_name;
      END IF;

      IF tbl_name IS NOT NULL THEN
        INSERT INTO pgboss.bam (name, version, status, queue, table_name, command)
        VALUES (
          command_name,
          version,
          'pending',
          queue_name,
          tbl_name,
          pgboss.job_table_format(command, tbl_name)
        );
        RETURN;
      END IF;

      INSERT INTO pgboss.bam (name, version, status, queue, table_name, command)
      SELECT
        command_name,
        version,
        'pending',
        NULL,
        'job_common',
        pgboss.job_table_format(command, 'job_common')
      UNION ALL
      SELECT
        command_name,
        version,
        'pending',
        queue.name,
        queue.table_name,
        pgboss.job_table_format(command, queue.table_name)
      FROM pgboss.queue
      WHERE partition = true;
    END;
    $$
    LANGUAGE plpgsql;
  ;

    CREATE TABLE pgboss.job (
      id uuid not null default gen_random_uuid(),
      name text not null,
      priority integer not null default(0),
      data jsonb,
      state pgboss.job_state not null default 'created',
      retry_limit integer not null default 2,
      retry_count integer not null default 0,
      retry_delay integer not null default 0,
      retry_backoff boolean not null default false,
      retry_delay_max integer,
      expire_seconds int not null default 900,
      deletion_seconds int not null default 604800,
      singleton_key text,
      singleton_on timestamp without time zone,
      group_id text,
      group_tier text,
      start_after timestamp with time zone not null default now(),
      created_on timestamp with time zone not null default now(),
      started_on timestamp with time zone,
      completed_on timestamp with time zone,
      keep_until timestamp with time zone NOT NULL default now() + interval '1209600',
      output jsonb,
      dead_letter text,
      policy text,
      heartbeat_on timestamp with time zone,
      heartbeat_seconds int,
      blocked boolean not null default false,
      blocking boolean not null default false,
      pending_dependencies int not null default 0,
      source_name text,
      source_id uuid,
      source_created_on timestamp with time zone,
      source_retry_count int,
      source_output jsonb,
      source_root_id uuid,
      trace_context jsonb,
      upsert_by_key bool
    ) PARTITION BY LIST (name)
  ;
ALTER TABLE pgboss.job ADD PRIMARY KEY (name, id);

    CREATE TABLE pgboss.job_common (LIKE pgboss.job INCLUDING GENERATED INCLUDING DEFAULTS);

    SELECT pgboss.job_table_run($cmd$ALTER TABLE pgboss.job ADD PRIMARY KEY (name, id)$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT q_fkey FOREIGN KEY (name) REFERENCES pgboss.queue (name) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT dlq_fkey FOREIGN KEY (dead_letter) REFERENCES pgboss.queue (name) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i1 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state = 'created' AND policy = 'short'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i2 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state = 'active' AND policy = 'singleton'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i3 ON pgboss.job (name, state, COALESCE(singleton_key, '')) WHERE state <= 'active' AND policy = 'stately'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i6 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state <= 'active' AND policy = 'exclusive'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i8 ON pgboss.job (name, singleton_key) WHERE state IN ('active', 'retry', 'failed') AND policy = 'key_strict_fifo'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i10 ON pgboss.job (name, singleton_key, state DESC, created_on, id) INCLUDE (start_after) WHERE state < 'active' AND NOT blocked AND policy = 'key_strict_fifo'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT job_key_strict_fifo_singleton_key_check CHECK (NOT (policy = 'key_strict_fifo' AND singleton_key IS NULL))$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i4 ON pgboss.job (name, singleton_on, COALESCE(singleton_key, '')) WHERE state <> 'cancelled' AND singleton_on IS NOT NULL$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i11 ON pgboss.job (name, priority DESC, created_on, start_after) WHERE state < 'active' AND NOT blocked$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i7 ON pgboss.job (name, group_id) WHERE state = 'active' AND group_id IS NOT NULL$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i9 ON pgboss.job (name, id) WHERE blocking AND state = 'completed'$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i12 ON pgboss.job (source_root_id) WHERE source_root_id IS NOT NULL$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE UNIQUE INDEX job_i13 ON pgboss.job (name, singleton_key) WHERE state = 'created' AND upsert_by_key$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i14 ON pgboss.job (name, state, blocked, start_after) WHERE state IN ('created', 'retry', 'active', 'failed')$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i15 ON pgboss.job (name, created_on)$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i16 ON pgboss.job (name, completed_on) WHERE completed_on IS NOT NULL$cmd$, 'job_common');
    SELECT pgboss.job_table_run($cmd$CREATE INDEX job_i17 ON pgboss.job (name, singleton_key, created_on) WHERE state < 'active' AND singleton_key IS NOT NULL$cmd$, 'job_common');

    ALTER TABLE pgboss.job ATTACH PARTITION pgboss.job_common DEFAULT;
  ;

    CREATE TABLE pgboss.warning (
      id uuid PRIMARY KEY default gen_random_uuid(),
      type text NOT NULL,
      message text NOT NULL,
      data jsonb,
      created_on timestamp with time zone NOT NULL DEFAULT now()
    )
  ;
CREATE INDEX warning_i1 ON pgboss.warning (created_on DESC);

    CREATE TABLE pgboss.queue_stats (
      id uuid NOT NULL DEFAULT gen_random_uuid(),
      name text NOT NULL,
      deferred_count int NOT NULL DEFAULT 0,
      queued_count   int NOT NULL DEFAULT 0,
      ready_count    int NOT NULL DEFAULT 0,
      active_count   int NOT NULL DEFAULT 0,
      failed_count   int NOT NULL DEFAULT 0,
      total_count    int NOT NULL DEFAULT 0,
      created_delta   int,
      completed_delta int,
      failed_delta    int,
      delta_seconds   int,
      delta_on        timestamptz,
      wait_bins       int[],
      run_bins        int[],
      ready_oldest_seconds int,
      captured_on timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (id, captured_on)
    ) PARTITION BY RANGE (captured_on)
  ;
CREATE INDEX queue_stats_i1 ON pgboss.queue_stats (name, captured_on DESC) INCLUDE (deferred_count, queued_count, ready_count, active_count, failed_count, total_count);
;

    DO $$
    DECLARE
      d date;
      i int;
      part_name text;
    BEGIN
      FOR i IN 0..1 LOOP
        d := (pgboss.job_now() AT TIME ZONE 'UTC')::date + i;
        part_name := 'queue_stats_' || to_char(d, 'YYYYMMDD');
        IF NOT EXISTS (
          SELECT 1 FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'pgboss' AND c.relname = part_name
        ) THEN
          EXECUTE format(
            'CREATE TABLE pgboss.%I PARTITION OF pgboss.queue_stats FOR VALUES FROM (%L) TO (%L)',
            part_name,
            to_char(d, 'YYYY-MM-DD') || ' 00:00:00+00',
            to_char(d + 1, 'YYYY-MM-DD') || ' 00:00:00+00'
          );
        END IF;
      END LOOP;
    END;
    $$
  ;

    CREATE TABLE pgboss.job_dependency (
      child_name text NOT NULL,
      child_id uuid NOT NULL,
      parent_name text NOT NULL,
      parent_id uuid NOT NULL,
      PRIMARY KEY (child_name, child_id, parent_name, parent_id)
    )
  ;
CREATE INDEX IF NOT EXISTS job_dep_parent_idx ON pgboss.job_dependency (parent_name, parent_id);

    CREATE TABLE pgboss.instance (
      id uuid PRIMARY KEY,
      name text,
      host text NOT NULL,
      pid int NOT NULL,
      version text NOT NULL,
      node_version text NOT NULL,
      application_name text,
      heartbeat_seconds int NOT NULL,
      supervise bool NOT NULL,
      schedule bool NOT NULL,
      migrate bool NOT NULL,
      persist_queue_stats bool NOT NULL,
      persist_warnings bool NOT NULL,
      pool_max int,
      pool_total int,
      pool_idle int,
      pool_waiting int,
      workers jsonb NOT NULL DEFAULT '[]'::jsonb,
      metrics jsonb,
      config jsonb NOT NULL DEFAULT '{}'::jsonb,
      crash_restarts int NOT NULL DEFAULT 0,
      crash_restarts_since timestamptz,
      started_on timestamptz NOT NULL DEFAULT now(),
      heartbeat_on timestamptz NOT NULL DEFAULT now(),
      stopped_on timestamptz
    )
  ;

    CREATE FUNCTION pgboss.create_queue(queue_name text, options jsonb)
    RETURNS VOID AS
    $$
    DECLARE
      tablename varchar := CASE WHEN options->>'partition' = 'true'
                            THEN 'j' || encode(sha224(queue_name::bytea), 'hex')
                            ELSE 'job_common'
                            END;
      queue_created_on timestamptz;
    BEGIN

      WITH q as (
        INSERT INTO pgboss.queue (
          name,
          policy,
          retry_limit,
          retry_delay,
          retry_backoff,
          retry_delay_max,
          expire_seconds,
          retention_seconds,
          deletion_seconds,
          warning_queued,
          dead_letter,
          partition,
          table_name,
          heartbeat_seconds,
          notify,
          created_on,
          updated_on
        )
        VALUES (
          queue_name,
          options->>'policy',
          COALESCE((options->>'retryLimit')::int, 2),
          COALESCE((options->>'retryDelay')::int, 0),
          COALESCE((options->>'retryBackoff')::bool, false),
          (options->>'retryDelayMax')::int,
          COALESCE((options->>'expireInSeconds')::int, 900),
          COALESCE((options->>'retentionSeconds')::int, 1209600),
          COALESCE((options->>'deleteAfterSeconds')::int, 604800),
          COALESCE((options->>'warningQueueSize')::int, 0),
          options->>'deadLetter',
          COALESCE((options->>'partition')::bool, false),
          tablename,
          (options->>'heartbeatSeconds')::int,
          COALESCE((options->>'notify')::bool, false),
          pgboss.job_now(),
          pgboss.job_now()
        )
        ON CONFLICT DO NOTHING
        RETURNING created_on
      )
      SELECT created_on into queue_created_on from q;

      IF queue_created_on IS NULL OR options->>'partition' IS DISTINCT FROM 'true' THEN
        RETURN;
      END IF;

      EXECUTE format('CREATE TABLE pgboss.%I (LIKE pgboss.job INCLUDING DEFAULTS)', tablename);

      EXECUTE pgboss.job_table_format($cmd$ALTER TABLE pgboss.job ADD PRIMARY KEY (name, id)$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT q_fkey FOREIGN KEY (name) REFERENCES pgboss.queue (name) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT dlq_fkey FOREIGN KEY (dead_letter) REFERENCES pgboss.queue (name) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED$cmd$, tablename);

      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i11 ON pgboss.job (name, priority DESC, created_on, start_after) WHERE state < 'active' AND NOT blocked$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i4 ON pgboss.job (name, singleton_on, COALESCE(singleton_key, '')) WHERE state <> 'cancelled' AND singleton_on IS NOT NULL$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i7 ON pgboss.job (name, group_id) WHERE state = 'active' AND group_id IS NOT NULL$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i9 ON pgboss.job (name, id) WHERE blocking AND state = 'completed'$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i12 ON pgboss.job (source_root_id) WHERE source_root_id IS NOT NULL$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i13 ON pgboss.job (name, singleton_key) WHERE state = 'created' AND upsert_by_key$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i14 ON pgboss.job (name, state, blocked, start_after) WHERE state IN ('created', 'retry', 'active', 'failed')$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i15 ON pgboss.job (name, created_on)$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i16 ON pgboss.job (name, completed_on) WHERE completed_on IS NOT NULL$cmd$, tablename);
      EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i17 ON pgboss.job (name, singleton_key, created_on) WHERE state < 'active' AND singleton_key IS NOT NULL$cmd$, tablename);

      IF options->>'policy' = 'short' THEN
        EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i1 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state = 'created' AND policy = 'short'$cmd$, tablename);
      ELSIF options->>'policy' = 'singleton' THEN
        EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i2 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state = 'active' AND policy = 'singleton'$cmd$, tablename);
      ELSIF options->>'policy' = 'stately' THEN
        EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i3 ON pgboss.job (name, state, COALESCE(singleton_key, '')) WHERE state <= 'active' AND policy = 'stately'$cmd$, tablename);
      ELSIF options->>'policy' = 'exclusive' THEN
        EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i6 ON pgboss.job (name, COALESCE(singleton_key, '')) WHERE state <= 'active' AND policy = 'exclusive'$cmd$, tablename);
      ELSIF options->>'policy' = 'key_strict_fifo' THEN
        EXECUTE pgboss.job_table_format($cmd$CREATE UNIQUE INDEX job_i8 ON pgboss.job (name, singleton_key) WHERE state IN ('active', 'retry', 'failed') AND policy = 'key_strict_fifo'$cmd$, tablename);
        EXECUTE pgboss.job_table_format($cmd$CREATE INDEX job_i10 ON pgboss.job (name, singleton_key, state DESC, created_on, id) INCLUDE (start_after) WHERE state < 'active' AND NOT blocked AND policy = 'key_strict_fifo'$cmd$, tablename);
        EXECUTE pgboss.job_table_format($cmd$ALTER TABLE pgboss.job ADD CONSTRAINT job_key_strict_fifo_singleton_key_check CHECK (NOT (policy = 'key_strict_fifo' AND singleton_key IS NULL))$cmd$, tablename);
      END IF;

      EXECUTE format('ALTER TABLE pgboss.%I ADD CONSTRAINT cjc CHECK (name=%L)', tablename, queue_name);
      EXECUTE format('ALTER TABLE pgboss.job ATTACH PARTITION pgboss.%I FOR VALUES IN (%L)', tablename, queue_name);
    END;
    $$
    LANGUAGE plpgsql;
  ;

    CREATE FUNCTION pgboss.delete_queue(queue_name text)
    RETURNS VOID AS
    $$
    DECLARE
      v_table varchar;
      v_partition bool;
    BEGIN
      
      SELECT table_name, partition
      FROM pgboss.queue
      WHERE name = queue_name
      INTO v_table, v_partition;

      IF v_partition THEN
        EXECUTE format('DROP TABLE IF EXISTS pgboss.%I', v_table);
      ELSE
        EXECUTE format('DELETE FROM pgboss.%I WHERE name = %L', v_table, queue_name);
      END IF;
    
      DELETE FROM pgboss.queue WHERE name = queue_name;
    END;
    $$
    LANGUAGE plpgsql;
  ;
INSERT INTO pgboss.version(version) VALUES ('48');

-- ===== configuração inicial =====
-- Configuração inicial de uma loja nova. EDITE os valores antes de rodar, ou
-- altere depois (veja o README). Textos entre aspas são JSON: '"texto"'.
INSERT INTO store_settings (key, value) VALUES
  ('store.name', '"Minha Loja"'),

  -- Cores em hexadecimal
  ('theme.colors', '{
    "primary": "#1f2937",
    "primaryForeground": "#ffffff",
    "background": "#ffffff",
    "foreground": "#111827",
    "muted": "#f3f4f6",
    "mutedForeground": "#4b5563",
    "border": "#e5e7eb"
  }'),

  -- Preço: 100 = 1%. Zero = sem desconto no PIX e sem acréscimo no cartão.
  ('pricing.pix_discount_bps', '0'),
  ('pricing.card_surcharge_bps', '0'),

  -- Unidade padrão dos produtos novos. ESCOLHA a do cliente antes de cadastrar produtos.
  --   por unidade: {"symbol":"un","scale":1,"min":1,"step":1,"singleLot":false}
  --   por metro:   {"symbol":"m","scale":100,"min":50,"step":10,"singleLot":true}
  --   por quilo:   {"symbol":"kg","scale":1000,"min":100,"step":100,"singleLot":false}
  ('stock.unit', '{"symbol":"un","scale":1,"min":1,"step":1,"singleLot":false}'),

  ('checkout.reservation_ttl_minutes', '30');

-- Frete: sem a linha, o checkout não consegue cotar a entrega. Veja o README.
-- INSERT INTO store_settings (key, value) VALUES ('shipping.config', '{
--   "originZip": "00000000",
--   "services": ["1", "2"],
--   "pickup": {"name": "Retirada na loja", "description": "Combinar horário"},
--   "freeAboveCents": null,
--   "table": [{"id": "economico", "name": "Econômico", "zipFrom": "00000000", "zipTo": "99999999",
--              "days": "5 a 10 dias úteis", "bands": [{"maxGrams": 1000, "cents": 2500}]}]
-- }');

-- Limites de quem fecha pedido e não paga. Sem a linha: 3 abertos, 10 por dia, sem teto de valor.
-- INSERT INTO store_settings (key, value) VALUES
--   ('checkout.hold_limits', '{"openOrders":3,"dailyCheckouts":10,"openCents":null}');

-- Pedido sem pagamento é cancelado após estas horas (0 = nunca). Sem a linha: 24. Também no painel.
-- INSERT INTO store_settings (key, value) VALUES ('checkout.cancel_unpaid_after_hours', '24');

-- Medição de audiência (também no painel). Sem as linhas: só cookies necessários.
-- INSERT INTO store_settings (key, value) VALUES
--   ('analytics.ga4_id', '"G-XXXXXXXXXX"'),
--   ('analytics.meta_pixel_id', '"000000000000000"');

-- Opcionais: sem a linha, o item não aparece na loja. Descomente e preencha.
-- INSERT INTO store_settings (key, value) VALUES
--   ('store.domain', '"loja.example.com"'),
--   ('legal.name', '"Razão social ou nome completo"'),  -- obrigatório para vender
--   ('legal.document', '"CNPJ ou CPF válido"'),         -- obrigatório para vender
--   ('store.logo_url', '"https://cdn.example.com/logo.png"'),
--   ('store.footer_text', '"Texto do rodapé."'),
--   ('contact.email', '"contato@example.com"'),
--   ('contact.phone', '"(00) 0000-0000"'),
--   ('contact.whatsapp', '"(00) 00000-0000"'),
--   ('contact.address', '"Rua, número, cidade"'),
--   ('shipping.policy_text', '"Prazos e regras de entrega."');

COMMIT;
