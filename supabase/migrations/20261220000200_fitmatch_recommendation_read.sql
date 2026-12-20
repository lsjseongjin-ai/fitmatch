-- Explicit current size publication; never choose an arbitrary newer table.
begin;
alter table fitmatch.measurement_sets add unique (id, size_id);
alter table fitmatch.verified_bindings add unique (id, measurement_set_id);
create table fitmatch.size_publications (
  size_id uuid primary key references fitmatch.product_sizes,
  binding_id uuid not null unique,
  measurement_set_id uuid not null unique,
  published_at timestamptz not null default now(),
  foreign key (measurement_set_id, size_id) references fitmatch.measurement_sets(id, size_id),
  foreign key (binding_id, measurement_set_id) references fitmatch.verified_bindings(id, measurement_set_id)
);
alter table fitmatch.size_publications enable row level security;
revoke all on fitmatch.size_publications from public, anon, authenticated;
grant select, insert, update, delete on fitmatch.size_publications to service_role;

-- Backend-only read projection. Read-time permissions are checked against
-- the current source; revocation or an archived product removes the row.
-- PostgreSQL 15+ security_invoker retains underlying table privileges/RLS.
create view fitmatch.recommendation_rows with (security_invoker = true) as
select p.id as product_id, v.id as variant_id, sz.id as size_id,
  p.model_name, b.name as brand_name, sz.size_label, v.color, v.season,
  ms.id as measurement_set_id, ms.table_version, ms.product_url,
  ms.original_unit, ms.protocol_version, mv.measurement_key, mv.method,
  mv.raw_unit, mv.raw_value, mv.normalized_cm,
  p.publication_state, ms.verification_status as measurement_status,
  src.verification_status as source_status, src.store_permission,
  src.reuse_permission, src.display_permission,
  (src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0
    and src.checked_at is not null) as permission_confirmed
from fitmatch.size_publications sp
join fitmatch.verified_bindings vb on vb.id = sp.binding_id and vb.measurement_set_id = sp.measurement_set_id
join fitmatch.measurement_sets ms on ms.id = sp.measurement_set_id and ms.size_id = sp.size_id
join fitmatch.product_sizes sz on sz.id = sp.size_id
join fitmatch.product_variants v on v.id = sz.variant_id
join fitmatch.products p on p.id = v.product_id
join fitmatch.brands b on b.id = p.brand_id
join fitmatch.sources src on src.id = ms.source_id
join fitmatch.measurement_values mv on mv.measurement_set_id = ms.id
where p.category = 'pants' and p.publication_state = 'published'
  and ms.measurement_kind = 'garment' and ms.protocol_version = 'garment-v1'
  and ms.verification_status = 'verified' and src.verification_status = 'verified'
  and src.store_permission = 'allowed' and src.reuse_permission = 'allowed' and src.display_permission = 'allowed'
  and src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0 and src.checked_at is not null;
revoke all on fitmatch.recommendation_rows from public, anon, authenticated;
grant select on fitmatch.recommendation_rows to service_role;
commit;
