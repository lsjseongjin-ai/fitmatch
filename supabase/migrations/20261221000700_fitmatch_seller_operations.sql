-- Commercial controls are independent of immutable approved measurement versions.
begin;
alter table fitmatch.seller_catalog_links
  add column seller_paused boolean not null default false,
  add column reviewer_hold boolean not null default false,
  add column commerce_revision integer not null default 0;
create table fitmatch.seller_size_offers(
  size_id uuid primary key references fitmatch.product_sizes,
  price_krw bigint not null check(price_krw between 0 and 9007199254740991),
  stock_status text not null default 'unknown' check(stock_status in ('unknown','in_stock','sold_out')),
  updated_at timestamptz not null default now()
);
create table fitmatch.seller_commerce_events(
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references fitmatch.products,
  draft_id uuid not null references fitmatch.seller_drafts,
  actor_id uuid references auth.users on delete set null,
  action text not null,
  before_state jsonb not null,
  after_state jsonb not null,
  reason text not null,
  created_at timestamptz not null default now()
);
alter table fitmatch.seller_size_offers enable row level security;
alter table fitmatch.seller_commerce_events enable row level security;
revoke all on fitmatch.seller_size_offers,fitmatch.seller_commerce_events from public,anon,authenticated,service_role;

-- New sizes start with the approved price and unknown stock. Existing size
-- offers remain independent of a later measurement-table revision.
create function fitmatch.refresh_seller_offers() returns trigger
language plpgsql set search_path='' as $$
begin
  delete from fitmatch.seller_size_offers o using fitmatch.product_sizes sz
    where o.size_id=sz.id and sz.variant_id=new.variant_id
      and not exists(select 1 from fitmatch.size_publications sp where sp.size_id=sz.id);
  insert into fitmatch.seller_size_offers(size_id,price_krw)
    select sz.id,(s->>'price_krw')::numeric::bigint
    from fitmatch.seller_drafts d
    cross join lateral pg_catalog.jsonb_array_elements(d.payload->'products') p
    cross join lateral pg_catalog.jsonb_array_elements(p->'sizes') s
    join fitmatch.product_sizes sz on sz.variant_id=new.variant_id
      and sz.size_key=pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(normalize(s->>'size_label',NFKC),'[[:space:]]+',' ','g')))
    join fitmatch.size_publications sp on sp.size_id=sz.id
    where d.id=new.current_draft_id and p->>'product_id'=new.seller_product_id
    on conflict(size_id) do nothing;
  return new;
end $$;
create trigger seller_refresh_offers after insert or update of current_draft_id on fitmatch.seller_catalog_links
for each row execute function fitmatch.refresh_seller_offers();
update fitmatch.seller_catalog_links set current_draft_id=current_draft_id;

-- Seller and independent reviewer share a narrow list, with distinct access.
create function public.fitmatch_list_managed_products(p_organization_id uuid,p_reviewer boolean,p_offset integer)
returns table(product_id uuid,draft_id uuid,organization_name text,brand text,name text,seller_paused boolean,reviewer_hold boolean,revision integer,sizes jsonb,publication_state text)
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_reviewer is null or
    (p_reviewer and (p_organization_id is not null or not exists(select 1 from fitmatch.catalog_reviewers r where r.user_id=auth.uid()))) or
    (not p_reviewer and not exists(select 1 from fitmatch.seller_memberships m where m.user_id=auth.uid() and m.organization_id=p_organization_id))
    then raise exception 'managed catalog forbidden' using errcode='42501'; end if;
  if p_offset is null or p_offset not between 0 and 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select l.product_id,l.current_draft_id,org.name,b.name,p.model_name,l.seller_paused,l.reviewer_hold,l.commerce_revision,
    coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('size_id',sz.id,'size_label',sz.size_label,'price_krw',o.price_krw,'stock_status',o.stock_status) order by sz.size_key)
      from fitmatch.product_sizes sz join fitmatch.seller_size_offers o on o.size_id=sz.id
      join fitmatch.size_publications sp on sp.size_id=sz.id where sz.variant_id=l.variant_id),'[]'::jsonb),p.publication_state
    from fitmatch.seller_catalog_links l join fitmatch.seller_organizations org on org.id=l.organization_id
    join fitmatch.products p on p.id=l.product_id join fitmatch.brands b on b.id=p.brand_id
    where (not p_reviewer and l.organization_id=p_organization_id) or
      (p_reviewer and not exists(select 1 from fitmatch.seller_memberships m where m.user_id=auth.uid() and m.organization_id=l.organization_id))
    order by l.product_id limit 21 offset p_offset;
end $$;

create function public.fitmatch_update_managed_product(p_product_id uuid,p_draft_id uuid,p_revision integer,p_action text,p_size_id uuid,p_price bigint,p_stock text,p_reason text,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare l fitmatch.seller_catalog_links%rowtype; org_id uuid; actor uuid:=auth.uid(); old_offer fitmatch.seller_size_offers%rowtype; before_state jsonb; after_state jsonb;
begin
  if actor is null then raise exception 'authentication required' using errcode='42501'; end if;
  if p_confirmed is distinct from true or p_revision is null or p_revision<0 or p_action is null or p_action not in ('pause','resume','hold','release','offer') or
    p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 1 and 500 or p_reason ~ '[[:cntrl:]]' or
    (p_action='offer' and (p_size_id is null or p_price is null or p_price not between 0 and 9007199254740991 or p_stock is null or p_stock not in ('unknown','in_stock','sold_out'))) or
    (p_action<>'offer' and (p_size_id is not null or p_price is not null or p_stock is not null))
    then raise exception 'invalid commerce update' using errcode='22023'; end if;
  select organization_id into org_id from fitmatch.seller_catalog_links where product_id=p_product_id;
  perform 1 from fitmatch.seller_organizations where id=org_id for update;
  select * into l from fitmatch.seller_catalog_links where product_id=p_product_id for update;
  if not found then raise exception 'managed product forbidden' using errcode='42501'; end if;
  if p_action in ('hold','release') then
    if not exists(select 1 from fitmatch.catalog_reviewers r where r.user_id=actor for share) or exists(select 1 from fitmatch.seller_memberships m where m.user_id=actor and m.organization_id=org_id)
      then raise exception 'independent reviewer required' using errcode='42501'; end if;
  elsif not exists(select 1 from fitmatch.seller_memberships m where m.user_id=actor and m.organization_id=org_id and m.role in ('owner','editor') for share)
    then raise exception 'seller editor required' using errcode='42501'; end if;
  if l.current_draft_id is distinct from p_draft_id or l.commerce_revision is distinct from p_revision then return 'conflict'; end if;
  before_state:=pg_catalog.jsonb_build_object('seller_paused',l.seller_paused,'reviewer_hold',l.reviewer_hold);
  if p_action='offer' then
    select o.* into old_offer from fitmatch.seller_size_offers o join fitmatch.product_sizes sz on sz.id=o.size_id join fitmatch.size_publications sp on sp.size_id=sz.id
      where o.size_id=p_size_id and sz.variant_id=l.variant_id for update of o;
    if not found then return 'conflict'; end if;
    before_state:=pg_catalog.to_jsonb(old_offer);
    update fitmatch.seller_size_offers set price_krw=p_price,stock_status=p_stock,updated_at=now() where size_id=p_size_id;
    after_state:=pg_catalog.jsonb_build_object('size_id',p_size_id,'price_krw',p_price,'stock_status',p_stock);
  end if;
  update fitmatch.seller_catalog_links set commerce_revision=commerce_revision+1,
    seller_paused=case p_action when 'pause' then true when 'resume' then false else seller_paused end,
    reviewer_hold=case p_action when 'hold' then true when 'release' then false else reviewer_hold end
    where product_id=p_product_id returning * into l;
  if p_action<>'offer' then after_state:=pg_catalog.jsonb_build_object('seller_paused',l.seller_paused,'reviewer_hold',l.reviewer_hold); end if;
  insert into fitmatch.seller_commerce_events(product_id,draft_id,actor_id,action,before_state,after_state,reason)
    values(p_product_id,p_draft_id,actor,p_action,before_state,after_state,pg_catalog.btrim(p_reason));
  return 'updated';
end $$;
revoke all on function public.fitmatch_list_managed_products(uuid,boolean,integer),public.fitmatch_update_managed_product(uuid,uuid,integer,text,uuid,bigint,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.fitmatch_list_managed_products(uuid,boolean,integer),public.fitmatch_update_managed_product(uuid,uuid,integer,text,uuid,bigint,text,text,boolean) to authenticated;
revoke all on function fitmatch.refresh_seller_offers() from public,anon,authenticated,service_role;
-- Existing trusted service role can read only the commerce columns the invoker view requires.
grant select(product_id,seller_paused,reviewer_hold) on fitmatch.seller_catalog_links to service_role;
grant select(size_id,price_krw,stock_status) on fitmatch.seller_size_offers to service_role;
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
  o.price_krw, o.stock_status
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
where (l.product_id is null or (not l.seller_paused and not l.reviewer_hold and o.size_id is not null and o.stock_status<>'sold_out'))
  and ms.first_published_at is not null and p.category = 'pants' and p.publication_state = 'published'
  and ms.measurement_kind = 'garment' and ms.protocol_version = 'garment-v1'
  and ms.verification_status = 'verified' and src.verification_status = 'verified'
  and src.store_permission = 'allowed' and src.reuse_permission = 'allowed' and src.display_permission = 'allowed'
  and src.permission_evidence is not null and length(trim(src.permission_evidence)) > 0 and src.checked_at is not null;
commit;
