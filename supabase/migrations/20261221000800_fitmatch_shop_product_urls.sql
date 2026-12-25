-- v17.6: narrow query allowlist, without changing approval, versioning or ACLs.
begin;
create function fitmatch.is_canonical_shop_url(p_url text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_url ~ '^https://(www[.])?anais[.]co[.]kr/(shop/shopdetail[.]html|m/product[.]html)[?]branduid=[1-9][0-9]{0,17}$'
      or p_url ~ '^https://(www[.])?morvern[.]co[.]kr/shop_view/[?]idx=[1-9][0-9]{0,17}$'
$$;

create function fitmatch.requires_shop_product_id(p_url text) returns boolean
language sql immutable strict set search_path = '' as $$
  select p_url ~* '^https://(www[.])?anais[.]co[.]kr/(shop/shopdetail[.]html|m/product[.]html)([?#]|$)'
      or p_url ~* '^https://(www[.])?morvern[.]co[.]kr/shop_view/([?#]|$)'
$$;

revoke all on function fitmatch.is_canonical_shop_url(text) from public, anon, authenticated, service_role;
revoke all on function fitmatch.requires_shop_product_id(text) from public, anon, authenticated, service_role;

create or replace function fitmatch.submit_seller_feed_draft(
  p_organization_id uuid, p_feed_key text, p_products jsonb, p_confirmed boolean
) returns table(draft_id uuid, result text)
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_feed_key text;
  v_product jsonb;
  v_size jsonb;
  v_measurement text;
  v_numeric numeric;
  v_size_count integer := 0;
  v_canonical jsonb;
  v_digest bytea;
  v_draft_id uuid;
begin
  if v_actor is null then raise exception 'authentication required' using errcode = '42501'; end if;
  -- Lock the membership during submission so a concurrent role change cannot
  -- race the authorization check. Read-only members cannot submit.
  select m.role into v_role from fitmatch.seller_memberships m
    where m.organization_id = p_organization_id and m.user_id = v_actor for share;
  if v_role is null or v_role not in ('owner','editor') then
    raise exception 'seller write permission required' using errcode = '42501';
  end if;
  select o.feed_key into v_feed_key from fitmatch.seller_organizations o
    where o.id = p_organization_id for share;
  if v_feed_key is null or p_feed_key is distinct from v_feed_key then
    raise exception 'seller feed not approved' using errcode = '42501';
  end if;
  if p_confirmed is distinct from true then raise exception 'confirmation required' using errcode = '22023'; end if;
  if p_products is null or pg_catalog.jsonb_typeof(p_products) is distinct from 'array'
    or pg_catalog.octet_length(p_products::text) > 1048576
  then raise exception 'invalid draft batch' using errcode = '22023'; end if;
  if pg_catalog.jsonb_array_length(p_products) not between 1 and 200 then
    raise exception 'invalid product count' using errcode = '22023';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(p_products) as p(item)
     group by item->>'product_id' having count(*) > 1)
    then raise exception 'duplicate product ID' using errcode = '22023'; end if;
  for v_product in select value from pg_catalog.jsonb_array_elements(p_products) loop
    if pg_catalog.jsonb_typeof(v_product) is distinct from 'object' then
      raise exception 'invalid product' using errcode = '22023'; end if;
    if (select count(*) from pg_catalog.jsonb_object_keys(v_product)) <> 7
      or pg_catalog.jsonb_typeof(v_product->'product_id') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_product->'brand') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_product->'name') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_product->'audience') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_product->'pants_type') is distinct from 'string'
      or coalesce(pg_catalog.jsonb_typeof(v_product->'product_url'),'missing') not in ('string','null')
      or pg_catalog.jsonb_typeof(v_product->'sizes') is distinct from 'array'
    then raise exception 'invalid product fields' using errcode = '22023'; end if;
    if v_product->>'product_id' !~ '^[A-Za-z0-9_-]{1,64}$'
      or pg_catalog.char_length(pg_catalog.btrim(v_product->>'brand')) not between 1 and 120
      or pg_catalog.char_length(pg_catalog.btrim(v_product->>'name')) not between 1 and 200
      or v_product->>'brand' ~ '[[:cntrl:]]' or v_product->>'name' ~ '[[:cntrl:]]'
      or v_product->>'audience' not in ('women','men','unisex')
      or v_product->>'pants_type' not in ('denim','slacks','cotton','chino','cargo')
      or (v_product->>'product_url' is not null and (
        pg_catalog.char_length(v_product->>'product_url') > 1000
        or not (fitmatch.is_canonical_shop_url(v_product->>'product_url') or (
          not fitmatch.requires_shop_product_id(v_product->>'product_url')
          and v_product->>'product_url' ~ '^https://[^/@?#[:space:]]+[.][^/@?#[:space:]]+(/[^@?#[:space:]]*)?$'
          and v_product->>'product_url' !~ '^https://[^/]*:'))))
    then raise exception 'invalid product metadata' using errcode = '22023'; end if;
    if pg_catalog.jsonb_array_length(v_product->'sizes') not between 1 and 100 then
      raise exception 'invalid size count' using errcode = '22023'; end if;
    v_size_count := v_size_count + pg_catalog.jsonb_array_length(v_product->'sizes');
    if v_size_count > 1000 then raise exception 'too many size rows' using errcode = '22023'; end if;
    if exists (select 1 from pg_catalog.jsonb_array_elements(v_product->'sizes') as s(item)
       group by pg_catalog.upper(pg_catalog.btrim(pg_catalog.regexp_replace(
         normalize(item->>'size_label', NFKC), '[[:space:]]+', ' ', 'g'))) having count(*) > 1)
      then raise exception 'duplicate size label' using errcode = '22023'; end if;
    for v_size in select value from pg_catalog.jsonb_array_elements(v_product->'sizes') loop
      if pg_catalog.jsonb_typeof(v_size) is distinct from 'object' then
        raise exception 'invalid size' using errcode = '22023'; end if;
      if (select count(*) from pg_catalog.jsonb_object_keys(v_size)) <> 3
        or pg_catalog.jsonb_typeof(v_size->'size_label') is distinct from 'string'
        or pg_catalog.jsonb_typeof(v_size->'price_krw') is distinct from 'number'
        or pg_catalog.jsonb_typeof(v_size->'measurements') is distinct from 'object'
      then raise exception 'invalid size fields' using errcode = '22023'; end if;
      v_numeric := (v_size->>'price_krw')::numeric;
      if pg_catalog.char_length(pg_catalog.btrim(v_size->>'size_label')) not between 1 and 50
        or v_size->>'size_label' ~ '[[:cntrl:]]' or v_numeric < 0 or v_numeric > 9007199254740991
        or v_numeric <> pg_catalog.trunc(v_numeric)
        or (select count(*) from pg_catalog.jsonb_object_keys(v_size->'measurements')) <> 6
      then raise exception 'invalid size metadata' using errcode = '22023'; end if;
      foreach v_measurement in array array['waist','hip','thigh','rise','hem','length'] loop
        if pg_catalog.jsonb_typeof(v_size->'measurements'->v_measurement) is distinct from 'number' then
          raise exception 'invalid measurement' using errcode = '22023'; end if;
        v_numeric := (v_size->'measurements'->>v_measurement)::numeric;
        if v_numeric <= 0 or v_numeric > 300 then
          raise exception 'invalid measurement range' using errcode = '22023'; end if;
      end loop;
    end loop;
  end loop;
  -- Canonicalize row order on the server before computing the receipt hash.
  -- JSONB object key order is canonical. Reordered products/sizes are retries.
  select pg_catalog.jsonb_agg(p.item || pg_catalog.jsonb_build_object('sizes',
    (select pg_catalog.jsonb_agg(s.item order by s.item->>'size_label' collate "C")
      from pg_catalog.jsonb_array_elements(p.item->'sizes') as s(item)))
    order by p.item->>'product_id' collate "C")
    into v_canonical from pg_catalog.jsonb_array_elements(p_products) as p(item);
  v_canonical := pg_catalog.jsonb_build_object('feed_key',v_feed_key,'products',v_canonical);
  v_digest := pg_catalog.sha256(pg_catalog.convert_to(v_canonical::text,'UTF8'));
  insert into fitmatch.seller_drafts(organization_id,title,payload,feed_digest,submitted_by)
    values(p_organization_id,'Seller feed draft',v_canonical,v_digest,v_actor)
    on conflict (organization_id,feed_digest) do nothing returning id into v_draft_id;
  if found then
    return query select v_draft_id, 'inserted'::text;
  else
    select d.id into v_draft_id from fitmatch.seller_drafts d
      where d.organization_id = p_organization_id and d.feed_digest = v_digest;
    return query select v_draft_id, 'unchanged'::text;
  end if;
end;
$$;

create or replace function fitmatch.publish_size(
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
  -- Public URLs are not network authority. Only allowlisted shop ID queries.
  if not (fitmatch.is_canonical_shop_url(v_set.product_url) or (
    not fitmatch.requires_shop_product_id(v_set.product_url)
    and v_set.product_url ~ '^https://[^/@?#:[:space:]]+[.][^/@?#:[:space:]]+(/[^@?#[:space:]]*)?$'))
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

commit;
