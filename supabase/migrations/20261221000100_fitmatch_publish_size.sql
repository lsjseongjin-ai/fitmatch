-- v13.1: trusted, explicit size publication and immutable measurement versions.
begin;
alter table fitmatch.measurement_sets add column first_published_at timestamptz;
-- The server may stage and verify data but cannot set or clear the seal.
revoke insert, update on fitmatch.measurement_sets from service_role;
grant insert (id,size_id,category,source_id,candidate_id,product_url,table_version,
  protocol_version,original_unit,measurement_kind,verification_status,retrieved_at)
  on fitmatch.measurement_sets to service_role;
grant update (size_id,category,source_id,candidate_id,product_url,table_version,
  protocol_version,original_unit,measurement_kind,verification_status,retrieved_at)
  on fitmatch.measurement_sets to service_role;
revoke insert, update, delete on fitmatch.size_publications from service_role;
-- Catalog identity is assigned at staging, not rewritten under a published
-- size. Product state remains explicitly revocable by the trusted server.
revoke update on fitmatch.product_sizes, fitmatch.product_variants, fitmatch.products from service_role;
grant update (publication_state) on fitmatch.products to service_role;

create table fitmatch.size_publication_events (
  id uuid primary key default gen_random_uuid(),
  size_id uuid not null references fitmatch.product_sizes,
  previous_binding_id uuid references fitmatch.verified_bindings,
  binding_id uuid references fitmatch.verified_bindings,
  reason text not null check (length(trim(reason)) between 1 and 500),
  recorded_at timestamptz not null default now(),
  check (previous_binding_id is distinct from binding_id)
);
alter table fitmatch.size_publication_events enable row level security;
revoke all on fitmatch.size_publication_events from public, anon, authenticated, service_role;
grant select on fitmatch.size_publication_events to service_role;

-- Verification status may be revoked, but all other fields of an ever-published
-- set are immutable even after replacement or withdrawal.
create function fitmatch.guard_published_measurement_set() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.first_published_at is not null then
    if tg_op = 'DELETE' then
      raise exception 'published measurement version is immutable' using errcode = '55000';
    end if;
    if (pg_catalog.to_jsonb(new) - 'verification_status')
      is distinct from (pg_catalog.to_jsonb(old) - 'verification_status') then
      raise exception 'published measurement version is immutable' using errcode = '55000';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_published_measurement_set before update or delete on fitmatch.measurement_sets
for each row execute function fitmatch.guard_published_measurement_set();

-- Lock the same parent row as the publisher before changing measurements or
-- binding evidence. Publication stamps that row, so a waiting write cannot
-- bypass the immutable check even if it started before publication.
create function fitmatch.guard_published_measurement_child() returns trigger
language plpgsql set search_path = '' as $$
declare v_set uuid; v_sealed timestamptz;
begin
  if tg_op = 'UPDATE' and new.measurement_set_id is distinct from old.measurement_set_id then
    raise exception 'measurement child cannot move between versions' using errcode = '55000';
  end if;
  if tg_op = 'INSERT' then v_set := new.measurement_set_id; else v_set := old.measurement_set_id; end if;
  select ms.first_published_at into v_sealed from fitmatch.measurement_sets ms where ms.id=v_set for update;
  if v_sealed is not null then
    raise exception 'published measurement version is immutable' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_published_measurement_values before insert or update or delete on fitmatch.measurement_values
for each row execute function fitmatch.guard_published_measurement_child();
create trigger guard_published_bindings before insert or update or delete on fitmatch.verified_bindings
for each row execute function fitmatch.guard_published_measurement_child();
revoke all on function fitmatch.guard_published_measurement_set() from public, anon, authenticated;
revoke all on function fitmatch.guard_published_measurement_child() from public, anon, authenticated;

-- A null binding explicitly withdraws the selected size. Expected binding is
-- a compare-and-set guard. A previously sealed/replaced set cannot be selected
-- again: a correction requires a fresh verified table/version.
create function fitmatch.publish_size(
  p_size_id uuid, p_binding_id uuid, p_expected_binding_id uuid, p_reason text, p_confirmed boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_size fitmatch.product_sizes%rowtype;
  v_product fitmatch.products%rowtype;
  v_set fitmatch.measurement_sets%rowtype;
  v_source fitmatch.sources%rowtype;
  v_current uuid;
  v_set_id uuid;
begin
  if p_confirmed is distinct from true or p_reason is null
    or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 1 and 500
    or p_reason ~ '[[:cntrl:]]' then
    raise exception 'explicit publication confirmation and reason required' using errcode = '22023';
  end if;
  select sz.* into v_size from fitmatch.product_sizes sz where sz.id=p_size_id for update;
  if not found or v_size.category <> 'pants' then
    raise exception 'unknown or unsupported size' using errcode = '22023';
  end if;
  select sp.binding_id into v_current from fitmatch.size_publications sp where sp.size_id=p_size_id;
  if p_binding_id is null then
    if v_current is null then return 'unchanged'; end if;
    if v_current is distinct from p_expected_binding_id then return 'conflict'; end if;
    delete from fitmatch.size_publications where size_id=p_size_id;
    insert into fitmatch.size_publication_events(size_id,previous_binding_id,binding_id,reason)
      values(p_size_id,v_current,null,pg_catalog.btrim(p_reason));
    return 'withdrawn';
  end if;

  -- Do not silently make draft/archived products public.
  select p.* into v_product from fitmatch.products p
    join fitmatch.product_variants v on v.product_id=p.id
    where v.id=v_size.variant_id for share of p,v;
  if not found or v_product.publication_state <> 'published' then
    raise exception 'product is not approved for publication' using errcode = '42501';
  end if;
  select vb.measurement_set_id into v_set_id from fitmatch.verified_bindings vb where vb.id=p_binding_id;
  if not found then raise exception 'unknown verified binding' using errcode = '22023'; end if;
  select ms.* into v_set from fitmatch.measurement_sets ms where ms.id=v_set_id for update;
  if not found or v_set.size_id is distinct from p_size_id or v_set.category <> 'pants'
    or v_set.protocol_version <> 'garment-v1' or v_set.measurement_kind <> 'garment'
    or v_set.verification_status <> 'verified' then
    raise exception 'unverified or incompatible measurement version' using errcode = '22023';
  end if;
  -- Recheck binding after locking its parent.
  if not exists(select 1 from fitmatch.verified_bindings vb where vb.id=p_binding_id
    and vb.measurement_set_id=v_set.id and pg_catalog.length(pg_catalog.btrim(vb.evidence))>0) then
    raise exception 'verified binding changed' using errcode = '22023';
  end if;
  select src.* into v_source from fitmatch.sources src where src.id=v_set.source_id for share;
  if not found or v_source.verification_status <> 'verified' or v_source.store_permission <> 'allowed'
    or v_source.reuse_permission <> 'allowed' or v_source.display_permission <> 'allowed'
    or v_source.checked_at is null or v_source.permission_evidence is null
    or pg_catalog.length(pg_catalog.btrim(v_source.permission_evidence))=0 then
    raise exception 'source does not permit publication' using errcode = '42501';
  end if;
  -- Store and display only public path URLs; never treat them as network authority.
  if v_set.product_url !~ '^https://[^/@?#:[:space:]]+[.][^/@?#:[:space:]]+(/[^@?#[:space:]]*)?$'
    or v_set.product_url ~ '^https://[0-9]+([.][0-9]+){3}(/|$)'
    or v_set.product_url ~* '^https://[^/]+[.](localhost|local|internal)(/|$)'
    or pg_catalog.strpos(v_set.product_url, pg_catalog.chr(92)) > 0 then
    raise exception 'invalid public product URL' using errcode = '22023';
  end if;
  if (select count(*) from fitmatch.measurement_values mv where mv.measurement_set_id=v_set.id
    and mv.measurement_key in ('waist_flat_width','hip_flat_width','thigh_flat_width','hem_flat_width','rise','pants_length')) <> 6 then
    raise exception 'six compatible measurements required' using errcode = '22023';
  end if;
  if v_current = p_binding_id and v_set.first_published_at is not null then return 'unchanged'; end if;
  if v_current is distinct from p_expected_binding_id then return 'conflict'; end if;
  if v_set.first_published_at is not null then
    raise exception 'publish a fresh verified version' using errcode = '55000';
  end if;
  update fitmatch.measurement_sets set first_published_at=pg_catalog.now() where id=v_set.id;
  insert into fitmatch.size_publications(size_id,binding_id,measurement_set_id)
    values(p_size_id,p_binding_id,v_set.id)
    on conflict (size_id) do update set binding_id=excluded.binding_id,
      measurement_set_id=excluded.measurement_set_id,published_at=pg_catalog.now();
  -- Legacy unsealed selection may equal the binding. It is explicitly reapproved
  -- and sealed, with an event representing its first trusted publication.
  insert into fitmatch.size_publication_events(size_id,previous_binding_id,binding_id,reason)
    values(p_size_id,case when v_current=p_binding_id then null else v_current end,p_binding_id,pg_catalog.btrim(p_reason));
  return 'published';
end;
$$;
revoke all on function fitmatch.publish_size(uuid,uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function fitmatch.publish_size(uuid,uuid,uuid,text,boolean) to service_role;

-- Earlier pilot selections are not grandfathered: only explicitly sealed
-- versions may be read by the recommendation adapter.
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
where ms.first_published_at is not null and p.category = 'pants' and p.publication_state = 'published'
  and ms.measurement_kind = 'garment' and ms.protocol_version = 'garment-v1'
  and ms.verification_status = 'verified' and src.verification_status = 'verified'
  and src.store_permission = 'allowed' and src.reuse_permission = 'allowed' and src.display_permission = 'allowed'
  and src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0 and src.checked_at is not null;
commit;
