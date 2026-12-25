-- Pilot: separately assigned reviewers, immutable draft revisions and atomic publication.
begin;
alter table fitmatch.seller_drafts
  add column review_state text not null default 'draft' check(review_state in ('draft','pending','cancelled','rejected','published')),
  add column review_reason text,
  add column review_basis jsonb,
  add column requested_by uuid references auth.users on delete set null,
  add column reviewed_by uuid references auth.users on delete set null,
  add column reviewed_at timestamptz;
create table fitmatch.catalog_reviewers(user_id uuid primary key references auth.users on delete cascade);
create table fitmatch.seller_catalog_links(
  organization_id uuid not null references fitmatch.seller_organizations,
  seller_product_id text not null,
  product_id uuid not null unique references fitmatch.products,
  variant_id uuid not null unique references fitmatch.product_variants,
  current_draft_id uuid not null references fitmatch.seller_drafts,
  primary key(organization_id,seller_product_id)
);
create table fitmatch.seller_review_events(
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references fitmatch.seller_drafts,
  actor_id uuid references auth.users on delete set null,
  action text not null check(action in ('request','cancel','reject','publish')),
  reason text,
  created_at timestamptz not null default now()
);
alter table fitmatch.catalog_reviewers enable row level security;
alter table fitmatch.seller_catalog_links enable row level security;
alter table fitmatch.seller_review_events enable row level security;
revoke all on fitmatch.catalog_reviewers,fitmatch.seller_catalog_links,fitmatch.seller_review_events from public,anon,authenticated,service_role;

-- Reuse the private organization list but expose only public-to-members workflow state.
drop function public.fitmatch_list_seller_drafts(uuid,integer);
create function public.fitmatch_list_seller_drafts(p_organization_id uuid,p_offset integer default 0)
returns table(draft_id uuid,created_at timestamptz,product_count integer,review_state text,review_reason text)
language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null or not exists(select 1 from fitmatch.seller_memberships m where m.organization_id=p_organization_id and m.user_id=auth.uid())
    then raise exception 'seller membership required' using errcode='42501'; end if;
  if p_offset is null or p_offset not between 0 and 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select d.id,d.created_at,pg_catalog.jsonb_array_length(d.payload->'products'),d.review_state,d.review_reason
    from fitmatch.seller_drafts d where d.organization_id=p_organization_id and d.feed_digest is not null
    order by d.created_at desc,d.id desc limit 21 offset p_offset;
end; $$;

create function public.fitmatch_request_seller_review(p_organization_id uuid,p_draft_id uuid,p_action text,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid(); v_role text; v_org fitmatch.seller_organizations%rowtype;
  v_draft fitmatch.seller_drafts%rowtype; v_basis jsonb;
begin
  if p_confirmed is distinct from true or p_action is null or p_action not in ('request','cancel')
    then raise exception 'invalid review request' using errcode='22023'; end if;
  select m.role into v_role from fitmatch.seller_memberships m where m.organization_id=p_organization_id and m.user_id=v_actor for share;
  if v_actor is null or v_role is null or v_role not in ('owner','editor') then raise exception 'seller write permission required' using errcode='42501'; end if;
  select * into v_org from fitmatch.seller_organizations where id=p_organization_id for update;
  select * into v_draft from fitmatch.seller_drafts where id=p_draft_id and organization_id=p_organization_id and feed_digest is not null for update;
  if not found then raise exception 'draft not found' using errcode='22023'; end if;
  if p_action='cancel' then
    if v_draft.review_state='cancelled' then return 'cancelled'; end if;
    if v_draft.review_state<>'pending' then return 'conflict'; end if;
    update fitmatch.seller_drafts set review_state='cancelled',review_basis=null where id=p_draft_id;
  else
    if v_org.feed_key is null or v_org.feed_key is distinct from v_draft.payload->>'feed_key' then raise exception 'unapproved feed' using errcode='42501'; end if;
    if v_draft.review_state='pending' then return 'pending'; end if;
    if v_draft.review_state not in ('draft','cancelled') then return 'conflict'; end if;
    if exists(select 1 from pg_catalog.jsonb_array_elements(v_draft.payload->'products') p
      where p->>'product_url' is null) then raise exception 'public product URL required' using errcode='22023'; end if;
    -- Capture exact current versions. A second pending batch cannot overwrite an intervening approval.
    select pg_catalog.jsonb_object_agg(p->>'product_id',l.current_draft_id) into v_basis
      from pg_catalog.jsonb_array_elements(v_draft.payload->'products') p
      left join fitmatch.seller_catalog_links l on l.organization_id=p_organization_id and l.seller_product_id=p->>'product_id';
    if exists(select 1 from pg_catalog.jsonb_array_elements(v_draft.payload->'products') p
      join fitmatch.seller_catalog_links l on l.organization_id=p_organization_id and l.seller_product_id=p->>'product_id'
      join fitmatch.seller_drafts prior on prior.id=l.current_draft_id where prior.created_at>=v_draft.created_at)
      then return 'conflict'; end if;
    update fitmatch.seller_drafts set review_state='pending',review_basis=v_basis,requested_by=v_actor,review_reason=null where id=p_draft_id;
  end if;
  insert into fitmatch.seller_review_events(draft_id,actor_id,action) values(p_draft_id,v_actor,p_action);
  return case when p_action='request' then 'pending' else 'cancelled' end;
end; $$;

-- Only a separately provisioned reviewer can read pending drafts. An organization
-- member cannot review their own organization's submissions, even with dual roles.
create function public.fitmatch_review_queue(p_offset integer default 0)
returns table(draft_id uuid,created_at timestamptz,organization_id uuid,organization_name text,product_count integer)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from fitmatch.catalog_reviewers r where r.user_id=auth.uid()) then raise exception 'reviewer required' using errcode='42501'; end if;
  if p_offset is null or p_offset not between 0 and 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select d.id,d.created_at,d.organization_id,o.name,pg_catalog.jsonb_array_length(d.payload->'products')
    from fitmatch.seller_drafts d join fitmatch.seller_organizations o on o.id=d.organization_id
    where d.review_state='pending' and d.requested_by is distinct from auth.uid() and not exists(select 1 from fitmatch.seller_memberships m where m.organization_id=d.organization_id and m.user_id=auth.uid())
    order by d.created_at,d.id limit 21 offset p_offset;
end; $$;

create function public.fitmatch_review_detail(p_draft_id uuid)
returns table(draft_id uuid,created_at timestamptz,feed_key text,products jsonb)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from fitmatch.catalog_reviewers r where r.user_id=auth.uid()) then raise exception 'reviewer required' using errcode='42501'; end if;
  return query select d.id,d.created_at,d.payload->>'feed_key',d.payload->'products'
    from fitmatch.seller_drafts d where d.id=p_draft_id and d.review_state='pending' and d.requested_by is distinct from auth.uid()
    and not exists(select 1 from fitmatch.seller_memberships m where m.organization_id=d.organization_id and m.user_id=auth.uid());
end; $$;

create function public.fitmatch_decide_seller_review(p_draft_id uuid,p_action text,p_reason text,p_evidence text,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $$
<<decision>>
declare
  actor uuid:=auth.uid(); org_id uuid; org fitmatch.seller_organizations%rowtype; d fitmatch.seller_drafts%rowtype;
  p jsonb; s jsonb; previous jsonb; l fitmatch.seller_catalog_links%rowtype; basis jsonb;
  brand_id uuid; product_id uuid; variant_id uuid; size_id uuid; source_id uuid; set_id uuid; binding_id uuid; current_binding uuid;
  size_key text; removed record; k record;
begin
  if not exists(select 1 from fitmatch.catalog_reviewers r where r.user_id=actor for share) then raise exception 'reviewer required' using errcode='42501'; end if;
  if p_confirmed is distinct from true or p_action is null or p_action not in ('publish','reject') or p_reason is null
    or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 1 and 500 or p_reason ~ '[[:cntrl:]]'
    or (p_action='publish' and (p_evidence is null or pg_catalog.length(pg_catalog.btrim(p_evidence)) not between 1 and 1000 or p_evidence ~ '[[:cntrl:]]'))
    then raise exception 'decision confirmation and evidence required' using errcode='22023'; end if;
  select organization_id into org_id from fitmatch.seller_drafts where id=p_draft_id;
  select * into org from fitmatch.seller_organizations where id=org_id for update;
  select * into d from fitmatch.seller_drafts where id=p_draft_id for update;
  if not found or exists(select 1 from fitmatch.seller_memberships m where m.organization_id=org_id and m.user_id=actor)
    or d.requested_by=actor then raise exception 'independent reviewer required' using errcode='42501'; end if;
  if d.review_state<>'pending' then return 'conflict'; end if;
  if p_action='reject' then
    update fitmatch.seller_drafts set review_state='rejected',review_reason=pg_catalog.btrim(p_reason),reviewed_by=actor,reviewed_at=now() where id=p_draft_id;
    insert into fitmatch.seller_review_events(draft_id,actor_id,action,reason) values(p_draft_id,actor,'reject',pg_catalog.btrim(p_reason));
    return 'rejected';
  end if;
  if org.feed_key is null or org.feed_key is distinct from d.payload->>'feed_key' then raise exception 'unapproved feed' using errcode='42501'; end if;
  select pg_catalog.jsonb_object_agg(pj->>'product_id',lk.current_draft_id) into basis
    from pg_catalog.jsonb_array_elements(d.payload->'products') pj
    left join fitmatch.seller_catalog_links lk on lk.organization_id=org_id and lk.seller_product_id=pj->>'product_id';
  if basis is distinct from d.review_basis then return 'conflict'; end if;
  -- Existing identities are immutable. Revisions can replace size tables, not relabel another model.
  for p in select value from pg_catalog.jsonb_array_elements(d.payload->'products') loop
    select * into l from fitmatch.seller_catalog_links lk where lk.organization_id=org_id and lk.seller_product_id=p->>'product_id';
    if found then
      select item into previous from fitmatch.seller_drafts prior cross join lateral pg_catalog.jsonb_array_elements(prior.payload->'products') item
        where prior.id=l.current_draft_id and item->>'product_id'=p->>'product_id';
      if previous is null or previous-'sizes' is distinct from p-'sizes' then return 'identity_conflict'; end if;
    end if;
  end loop;
  insert into fitmatch.sources(provider,kind,organization_id,verification_status,store_permission,reuse_permission,display_permission,permission_evidence,checked_at)
    values(org.name,'seller_provided',org_id,'verified','allowed','allowed','allowed',pg_catalog.btrim(p_evidence),now()) returning id into source_id;
  for p in select value from pg_catalog.jsonb_array_elements(d.payload->'products') loop
    select * into l from fitmatch.seller_catalog_links lk where lk.organization_id=org_id and lk.seller_product_id=p->>'product_id';
    if found then
      product_id:=l.product_id; variant_id:=l.variant_id;
      -- Do not silently reopen a product archived by the trusted administrator.
      if not exists(select 1 from fitmatch.products x where x.id=decision.product_id and x.publication_state='published') then
        raise exception 'product not publishable' using errcode='42501'; end if;
    else
      insert into fitmatch.brands(name) values(p->>'brand') returning id into brand_id;
      insert into fitmatch.products(brand_id,category,model_name,model_code,publication_state)
        values(brand_id,'pants',p->>'name',p->>'product_id','published') returning id into product_id;
      insert into fitmatch.product_variants(product_id,category,variant_key) values(product_id,'pants','seller-default') returning id into variant_id;
    end if;
    for s in select value from pg_catalog.jsonb_array_elements(p->'sizes') loop
      size_key:=pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(normalize(s->>'size_label',NFKC),'[[:space:]]+',' ','g')));
      select sz.id into size_id from fitmatch.product_sizes sz where sz.variant_id=decision.variant_id and sz.size_key=decision.size_key;
      if not found then
        insert into fitmatch.product_sizes(variant_id,category,size_key,size_label) values(variant_id,'pants',size_key,s->>'size_label') returning id into size_id;
      end if;
      select sp.binding_id into current_binding from fitmatch.size_publications sp where sp.size_id=decision.size_id;
      insert into fitmatch.measurement_sets(size_id,category,source_id,candidate_id,product_url,table_version,protocol_version,original_unit,verification_status,retrieved_at)
        values(size_id,'pants',source_id,p->>'product_id',p->>'product_url',d.id::text,'garment-v1','cm','verified',now()) returning id into set_id;
      for k in select * from (values('waist','waist_flat_width','flat_width'),('hip','hip_flat_width','flat_width'),('thigh','thigh_flat_width','flat_width'),('hem','hem_flat_width','flat_width'),('rise','rise','linear_length'),('length','pants_length','linear_length')) as keys(raw_key,measurement_key,method) loop
        insert into fitmatch.measurement_values(measurement_set_id,category,protocol_version,measurement_key,method,raw_label,raw_unit,raw_value)
          values(set_id,'pants','garment-v1',k.measurement_key,k.method,k.raw_key,'cm',(s->'measurements'->>k.raw_key)::numeric);
      end loop;
      insert into fitmatch.verified_bindings(measurement_set_id,evidence) values(set_id,pg_catalog.btrim(p_reason)) returning id into binding_id;
      if fitmatch.publish_size(size_id,binding_id,current_binding,p_reason,true)<>'published' then raise exception 'publication conflict' using errcode='40001'; end if;
    end loop;
    -- A revision is the complete table for this product. Unlisted sizes are withdrawn, not left stale.
    for removed in select sz.id,sp.binding_id from fitmatch.product_sizes sz join fitmatch.size_publications sp on sp.size_id=sz.id
      where sz.variant_id=decision.variant_id and not exists(select 1 from pg_catalog.jsonb_array_elements(p->'sizes') ss
        where pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(normalize(ss->>'size_label',NFKC),'[[:space:]]+',' ','g')))=sz.size_key)
    loop
      if fitmatch.publish_size(removed.id,null,removed.binding_id,p_reason,true)<>'withdrawn' then raise exception 'withdrawal conflict' using errcode='40001'; end if;
    end loop;
    insert into fitmatch.seller_catalog_links(organization_id,seller_product_id,product_id,variant_id,current_draft_id)
      values(org_id,p->>'product_id',product_id,variant_id,d.id)
      on conflict(organization_id,seller_product_id) do update set current_draft_id=excluded.current_draft_id;
  end loop;
  update fitmatch.seller_drafts set review_state='published',review_reason=null,reviewed_by=actor,reviewed_at=now() where id=d.id;
  insert into fitmatch.seller_review_events(draft_id,actor_id,action,reason) values(d.id,actor,'publish',pg_catalog.btrim(p_reason));
  return 'published';
end; $$;

revoke all on function public.fitmatch_list_seller_drafts(uuid,integer),public.fitmatch_request_seller_review(uuid,uuid,text,boolean),
 public.fitmatch_review_queue(integer),public.fitmatch_review_detail(uuid),public.fitmatch_decide_seller_review(uuid,text,text,text,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.fitmatch_list_seller_drafts(uuid,integer),public.fitmatch_request_seller_review(uuid,uuid,text,boolean),
 public.fitmatch_review_queue(integer),public.fitmatch_review_detail(uuid),public.fitmatch_decide_seller_review(uuid,text,text,text,boolean) to authenticated;
commit;
