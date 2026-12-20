-- Private seller batch submission. No catalog publication or verification.
begin;
alter table fitmatch.seller_organizations add column feed_key text unique
  check (feed_key ~ '^[A-Za-z0-9_-]{1,64}$');
alter table fitmatch.seller_drafts add column feed_digest bytea
  check (feed_digest is null or octet_length(feed_digest) = 32);
alter table fitmatch.seller_drafts add column submitted_by uuid references auth.users(id) on delete set null;
alter table fitmatch.seller_drafts add unique (organization_id, feed_digest);

create function fitmatch.submit_seller_feed_draft(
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
        or v_product->>'product_url' !~ '^https://[^/@?#[:space:]]+[.][^/@?#[:space:]]+(/[^@?#[:space:]]*)?$'
        or v_product->>'product_url' ~ '^https://[^/]*:'))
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
revoke all on function fitmatch.submit_seller_feed_draft(uuid,text,jsonb,boolean) from public, anon, authenticated;
grant execute on function fitmatch.submit_seller_feed_draft(uuid,text,jsonb,boolean) to authenticated;
commit;
