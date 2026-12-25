-- v12.1: initial Supabase/PostgreSQL evaluation schema.
-- No deployment or exposure through the Data API is implied by this migration.
begin;
create schema fitmatch;
revoke all on schema fitmatch from public, anon, authenticated;
grant usage on schema fitmatch to authenticated, service_role;

create table fitmatch.seller_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  created_at timestamptz not null default now()
);

create table fitmatch.seller_memberships (
  organization_id uuid not null references fitmatch.seller_organizations on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  primary key (organization_id, user_id)
);
create index seller_memberships_user_idx on fitmatch.seller_memberships(user_id);

-- Seller submissions are never the public catalog. Publishing is a future,
-- trusted transaction that validates source and all sizes.
create table fitmatch.seller_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references fitmatch.seller_organizations,
  title text not null check (length(trim(title)) between 1 and 200),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);
create index seller_drafts_org_idx on fitmatch.seller_drafts(organization_id);

create table fitmatch.brands (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200)
);
create table fitmatch.products (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references fitmatch.brands,
  category text not null check (category in ('pants', 'short_sleeve_tshirt', 'jacket')),
  model_name text not null check (length(trim(model_name)) between 1 and 200),
  model_code text,
  publication_state text not null default 'draft' check (publication_state in ('draft', 'published', 'archived')),
  unique (id, category)
);
create table fitmatch.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null,
  category text not null,
  variant_key text not null check (length(trim(variant_key)) between 1 and 200),
  color text,
  season text,
  unique (product_id, variant_key),
  unique (id, category),
  foreign key (product_id, category) references fitmatch.products(id, category)
);
create table fitmatch.product_sizes (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null,
  category text not null,
  size_key text not null check (length(trim(size_key)) between 1 and 100),
  size_label text not null check (length(trim(size_label)) between 1 and 100),
  unique (variant_id, size_key),
  unique (id, category),
  foreign key (variant_id, category) references fitmatch.product_variants(id, category)
);

create table fitmatch.sources (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (length(trim(provider)) between 1 and 200),
  kind text not null check (kind in ('seller_provided', 'external_lookup')),
  organization_id uuid references fitmatch.seller_organizations,
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'verified', 'rejected')),
  lookup_permission text not null default 'unknown' check (lookup_permission in ('unknown', 'allowed', 'denied')),
  store_permission text not null default 'unknown' check (store_permission in ('unknown', 'allowed', 'denied')),
  reuse_permission text not null default 'unknown' check (reuse_permission in ('unknown', 'allowed', 'denied')),
  display_permission text not null default 'unknown' check (display_permission in ('unknown', 'allowed', 'denied')),
  permission_evidence text,
  checked_at timestamptz,
  check ((kind = 'seller_provided') = (organization_id is not null)),
  check (('allowed' not in (lookup_permission, store_permission, reuse_permission, display_permission))
    or (permission_evidence is not null and length(trim(permission_evidence)) > 0 and checked_at is not null))
);

create table fitmatch.measurement_definitions (
  category text not null check (category in ('pants', 'short_sleeve_tshirt', 'jacket')),
  protocol_version text not null,
  measurement_key text not null,
  method text not null check (method in ('flat_width', 'circumference', 'linear_length')),
  primary key (category, protocol_version, measurement_key),
  unique (category, protocol_version, measurement_key, method)
);
insert into fitmatch.measurement_definitions(category, protocol_version, measurement_key, method) values
  ('pants', 'garment-v1', 'waist_flat_width', 'flat_width'),
  ('pants', 'garment-v1', 'hip_flat_width', 'flat_width'),
  ('pants', 'garment-v1', 'thigh_flat_width', 'flat_width'),
  ('pants', 'garment-v1', 'hem_flat_width', 'flat_width'),
  ('pants', 'garment-v1', 'waist_circumference', 'circumference'),
  ('pants', 'garment-v1', 'hip_circumference', 'circumference'),
  ('pants', 'garment-v1', 'thigh_circumference', 'circumference'),
  ('pants', 'garment-v1', 'hem_circumference', 'circumference'),
  ('pants', 'garment-v1', 'rise', 'linear_length'),
  ('pants', 'garment-v1', 'pants_length', 'linear_length'),
  ('pants', 'garment-v1', 'inseam', 'linear_length');
insert into fitmatch.measurement_definitions(category, protocol_version, measurement_key, method)
select c.category, 'garment-v1', v.key, v.method
from (values ('short_sleeve_tshirt'), ('jacket')) as c(category)
cross join (values ('body_length', 'linear_length'), ('shoulder_width', 'linear_length'),
  ('chest_flat_width', 'flat_width'), ('chest_circumference', 'circumference'), ('sleeve_length', 'linear_length')) as v(key, method);

create table fitmatch.measurement_sets (
  id uuid primary key default gen_random_uuid(),
  size_id uuid not null,
  category text not null,
  source_id uuid not null references fitmatch.sources,
  candidate_id text not null check (length(trim(candidate_id)) between 1 and 500),
  product_url text not null check (product_url like 'https://%' and length(product_url) <= 1000),
  table_version text not null check (length(trim(table_version)) between 1 and 200),
  protocol_version text not null check (length(trim(protocol_version)) > 0),
  original_unit text not null check (original_unit in ('cm', 'inch')),
  measurement_kind text not null default 'garment' check (measurement_kind = 'garment'),
  verification_status text not null default 'unverified' check (verification_status in ('unverified', 'verified', 'rejected')),
  retrieved_at timestamptz not null,
  unique (source_id, candidate_id, size_id, table_version),
  unique (id, category, protocol_version, original_unit),
  foreign key (size_id, category) references fitmatch.product_sizes(id, category)
);
create index measurement_sets_size_idx on fitmatch.measurement_sets(size_id);

-- Only parsed numeric garment measurements live here. Missing values are
-- absent rows. Unparsed source text belongs to a future approved staging store.
create table fitmatch.measurement_values (
  measurement_set_id uuid not null,
  category text not null,
  protocol_version text not null,
  measurement_key text not null,
  method text not null,
  raw_label text not null check (length(trim(raw_label)) between 1 and 200),
  raw_unit text not null check (raw_unit in ('cm', 'inch')),
  raw_value numeric not null check (raw_value > 0 and raw_value <= 300),
  normalized_cm numeric generated always as (
    case when raw_unit = 'inch' then raw_value * 2.54 else raw_value end
  ) stored,
  check (normalized_cm > 0 and normalized_cm <= 300),
  primary key (measurement_set_id, measurement_key),
  foreign key (measurement_set_id, category, protocol_version, raw_unit)
    references fitmatch.measurement_sets(id, category, protocol_version, original_unit),
  foreign key (category, protocol_version, measurement_key, method)
    references fitmatch.measurement_definitions(category, protocol_version, measurement_key, method)
);

-- Only trusted server code writes verification records after checking
-- identity, sources and measurements; existence alone is not authorization.
create table fitmatch.verified_bindings (
  id uuid primary key default gen_random_uuid(),
  measurement_set_id uuid not null unique references fitmatch.measurement_sets,
  evidence text not null check (length(trim(evidence)) > 0),
  verified_at timestamptz not null default now()
);

-- Users may save a garment even if lookup fails. They cannot give it
-- verified measurement status or attach a trusted binding directly.
create table fitmatch.wardrobe_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  input_kind text not null check (input_kind in ('name', 'url')),
  input_text text not null check (length(trim(input_text)) between 1 and 1000),
  purchased_size_label text not null check (length(trim(purchased_size_label)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (owner_id, id)
);
create index wardrobe_owner_idx on fitmatch.wardrobe_items(owner_id);

create table fitmatch.private_references (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  wardrobe_item_id uuid not null,
  binding_id uuid not null references fitmatch.verified_bindings,
  measurement_fingerprint text not null check (measurement_fingerprint ~ '^[0-9a-f]{64}$'),
  retrieved_at timestamptz not null,
  confirmed_at timestamptz not null default now(),
  unique (owner_id, binding_id),
  foreign key (owner_id, wardrobe_item_id) references fitmatch.wardrobe_items(owner_id, id) on delete cascade
);

-- Default-deny all catalog, source, verified-reference and publishing data.
-- Database privileges are explicit, and the service role is backend-only.
revoke all on all tables in schema fitmatch from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema fitmatch to service_role;

alter table fitmatch.seller_organizations enable row level security;
alter table fitmatch.seller_memberships enable row level security;
alter table fitmatch.seller_drafts enable row level security;
alter table fitmatch.brands enable row level security;
alter table fitmatch.products enable row level security;
alter table fitmatch.product_variants enable row level security;
alter table fitmatch.product_sizes enable row level security;
alter table fitmatch.sources enable row level security;
alter table fitmatch.measurement_definitions enable row level security;
alter table fitmatch.measurement_sets enable row level security;
alter table fitmatch.measurement_values enable row level security;
alter table fitmatch.verified_bindings enable row level security;
alter table fitmatch.wardrobe_items enable row level security;
alter table fitmatch.private_references enable row level security;

grant select on fitmatch.seller_memberships, fitmatch.seller_organizations, fitmatch.seller_drafts to authenticated;
create policy membership_own_read on fitmatch.seller_memberships for select to authenticated
  using (user_id = (select auth.uid()));
create policy organization_member_read on fitmatch.seller_organizations for select to authenticated
  using (exists (select 1 from fitmatch.seller_memberships m where m.organization_id = seller_organizations.id and m.user_id = (select auth.uid())));
create policy draft_member_read on fitmatch.seller_drafts for select to authenticated
  using (exists (select 1 from fitmatch.seller_memberships m where m.organization_id = seller_drafts.organization_id and m.user_id = (select auth.uid())));

grant select, delete on fitmatch.wardrobe_items to authenticated;
grant insert (input_kind, input_text, purchased_size_label) on fitmatch.wardrobe_items to authenticated;
-- Editing identity fields of a saved garment would invalidate a trusted
-- reference. Use a separate new item until a trusted edit transaction exists.
create policy wardrobe_own_read on fitmatch.wardrobe_items for select to authenticated
  using (owner_id = (select auth.uid()));
create policy wardrobe_own_insert on fitmatch.wardrobe_items for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy wardrobe_own_delete on fitmatch.wardrobe_items for delete to authenticated
  using (owner_id = (select auth.uid()));

commit;
