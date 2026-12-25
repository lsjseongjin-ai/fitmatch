-- v18: project only approved listing classifications and separately authorized product thumbnails.
begin;
alter table fitmatch.seller_catalog_links
  add column audience text check(audience in ('women','men','unisex')),
  add column pants_type text check(pants_type in ('denim','slacks','cotton','chino','cargo')),
  add check ((audience is null) = (pants_type is null));

-- Existing link identities are immutable; derive classification from the exact
-- current approved seller snapshot, not a browser field or broad draft grant.
update fitmatch.seller_catalog_links l set audience=x.audience,pants_type=x.pants_type
from (select lk.product_id,p->>'audience' audience,p->>'pants_type' pants_type
  from fitmatch.seller_catalog_links lk join fitmatch.seller_drafts d on d.id=lk.current_draft_id and d.organization_id=lk.organization_id
  cross join lateral pg_catalog.jsonb_array_elements(d.payload->'products') p
  where d.review_state='published' and p->>'product_id'=lk.seller_product_id) x
where l.product_id=x.product_id;
create function fitmatch.project_seller_classification() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select p->>'audience',p->>'pants_type' into new.audience,new.pants_type
  from fitmatch.seller_drafts d cross join lateral pg_catalog.jsonb_array_elements(d.payload->'products') p
  where d.id=new.current_draft_id and d.organization_id=new.organization_id
    and d.review_state in ('pending','published') and p->>'product_id'=new.seller_product_id;
  if new.audience is null or new.pants_type is null then
    raise exception 'approved seller classification required' using errcode='22023';
  end if;
  return new;
end $$;
create trigger project_seller_classification before insert or update of current_draft_id on fitmatch.seller_catalog_links
for each row execute function fitmatch.project_seller_classification();
revoke all on function fitmatch.project_seller_classification() from public,anon,authenticated,service_role;
grant select(audience,pants_type) on fitmatch.seller_catalog_links to service_role;

-- Operator-only pilot storage. No external URL fetch or seller upload endpoint.
-- An operator must re-encode a rights-cleared garment photo as a small PNG.
create table fitmatch.variant_product_images(
  variant_id uuid primary key references fitmatch.product_variants,
  png_bytes bytea not null check(octet_length(png_bytes) between 33 and 262144
    and substring(png_bytes from 1 for 8)=decode('89504e470d0a1a0a','hex')
    and substring(png_bytes from 13 for 4)=decode('49484452','hex')),
  store_allowed boolean not null default false,
  display_allowed boolean not null default false,
  permission_evidence text,
  approved_at timestamptz,
  revoked_at timestamptz,
  check(approved_at is null or (permission_evidence is not null and length(trim(permission_evidence)) between 1 and 1000))
);
alter table fitmatch.variant_product_images enable row level security;
revoke all on fitmatch.variant_product_images from public,anon,authenticated,service_role,fitmatch_recommendation_reader;
grant select(variant_id,store_allowed,display_allowed,approved_at,revoked_at) on fitmatch.variant_product_images to service_role;
create or replace view fitmatch.recommendation_rows with (security_invoker = true) as
select p.id as product_id, v.id as variant_id, sz.id as size_id,
  p.model_name, b.name as brand_name, sz.size_label, v.color, v.season,
  ms.id as measurement_set_id, ms.table_version, ms.product_url,
  ms.original_unit, ms.protocol_version, mv.measurement_key, mv.method,
  mv.raw_unit, mv.raw_value, mv.normalized_cm,
  p.publication_state, ms.verification_status as measurement_status,
  src.verification_status as source_status, src.store_permission,
  src.reuse_permission, src.display_permission,
  (src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0
    and src.checked_at is not null) as permission_confirmed,
  o.price_krw, o.stock_status, l.audience, l.pants_type,
  (im.variant_id is not null) as image_available
from fitmatch.size_publications sp
join fitmatch.verified_bindings vb on vb.id = sp.binding_id and vb.measurement_set_id = sp.measurement_set_id
join fitmatch.measurement_sets ms on ms.id = sp.measurement_set_id and ms.size_id = sp.size_id
join fitmatch.product_sizes sz on sz.id = sp.size_id
join fitmatch.product_variants v on v.id = sz.variant_id
join fitmatch.products p on p.id = v.product_id
join fitmatch.brands b on b.id = p.brand_id
join fitmatch.sources src on src.id = ms.source_id
join fitmatch.measurement_values mv on mv.measurement_set_id = ms.id
left join fitmatch.seller_catalog_links l on l.product_id=p.id
left join fitmatch.seller_size_offers o on o.size_id=sz.id
left join fitmatch.variant_product_images im on im.variant_id=v.id and im.store_allowed and im.display_allowed
  and im.approved_at is not null and im.revoked_at is null
where (l.product_id is null or (not l.seller_paused and not l.reviewer_hold and o.size_id is not null and o.stock_status<>'sold_out'))
  and ms.first_published_at is not null and p.category = 'pants' and p.publication_state = 'published'
  and ms.measurement_kind = 'garment' and ms.protocol_version = 'garment-v1'
  and ms.verification_status = 'verified' and src.verification_status = 'verified'
  and src.store_permission = 'allowed' and src.reuse_permission = 'allowed' and src.display_permission = 'allowed'
  and src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0 and src.checked_at is not null;

-- The restricted read role receives bytes only for a currently visible
-- approved variant, never the evidence or raw table. Revocation/stock holds
-- apply at the same snapshot as the public catalog.
create function fitmatch.read_product_image(p_variant_id uuid) returns table(png_bytes bytea)
language sql stable security definer set search_path='' as $$
  select im.png_bytes from fitmatch.variant_product_images im
  where im.variant_id=p_variant_id and exists (
    select 1 from fitmatch.recommendation_rows r where r.variant_id=im.variant_id and r.image_available)
$$;
revoke all on function fitmatch.read_product_image(uuid) from public,anon,authenticated,service_role;
grant execute on function fitmatch.read_product_image(uuid) to fitmatch_recommendation_reader;
commit;
