-- Explicit metadata-only legacy import. Applied only to a disposable/local
-- database until RLS, authentication and concurrency tests pass.
begin;
create table fitmatch.wardrobe_import_receipts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  legacy_key text not null check (legacy_key in ('my-fit-v1','confirmed-references-v1')),
  legacy_id text not null check (legacy_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  fingerprint bytea not null check (octet_length(fingerprint) = 32),
  wardrobe_item_id uuid,
  imported_at timestamptz not null default now(),
  primary key (owner_id, legacy_key, legacy_id),
  foreign key (owner_id, wardrobe_item_id) references fitmatch.wardrobe_items(owner_id,id)
    on delete set null (wardrobe_item_id)
);
alter table fitmatch.wardrobe_import_receipts enable row level security;
revoke all on fitmatch.wardrobe_import_receipts from public, anon, authenticated;
grant select, insert, update, delete on fitmatch.wardrobe_import_receipts to service_role;

-- This narrowly scoped definer accepts metadata only, derives ownership
-- from the authenticated JWT, and never accepts catalog/verification fields.
-- A batch is atomic on SQL errors. Existing conflicting IDs are reported,
-- not overwritten. Deleted imported items are not resurrected on retry.
create function fitmatch.import_wardrobe_metadata(p_items jsonb, p_confirmed boolean)
returns table(legacy_key text, legacy_id text, result text, wardrobe_item_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_item jsonb;
  v_key text;
  v_id text;
  v_kind text;
  v_text text;
  v_size text;
  v_fingerprint bytea;
  v_prior fitmatch.wardrobe_import_receipts%rowtype;
  v_wardrobe_id uuid;
begin
  if v_owner is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_confirmed is distinct from true then raise exception 'confirmation required' using errcode = '22023'; end if;
  if p_items is null or pg_catalog.jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'invalid import batch' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'invalid import batch length' using errcode = '22023';
  end if;
  if exists (select 1 from pg_catalog.jsonb_array_elements(p_items) as entries(item)
    group by item->>'legacy_key', item->>'legacy_id' having count(*) > 1) then
    raise exception 'duplicate import key' using errcode = '22023';
  end if;
  -- Serialize imports for the same account. Lock collisions only serialize
  -- unrelated accounts; uniqueness still depends on the owner-scoped PK.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text, 0));
  for v_item in select value from pg_catalog.jsonb_array_elements(p_items) loop
    if pg_catalog.jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'invalid import row' using errcode = '22023';
    end if;
    if (select count(*) from pg_catalog.jsonb_object_keys(v_item)) <> 5
      or pg_catalog.jsonb_typeof(v_item->'legacy_key') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item->'legacy_id') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item->'input_kind') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item->'input_text') is distinct from 'string'
      or pg_catalog.jsonb_typeof(v_item->'purchased_size_label') is distinct from 'string'
    then raise exception 'invalid import fields' using errcode = '22023'; end if;
    v_key := v_item->>'legacy_key';
    v_id := v_item->>'legacy_id';
    v_kind := v_item->>'input_kind';
    v_text := pg_catalog.btrim(v_item->>'input_text');
    v_size := pg_catalog.btrim(v_item->>'purchased_size_label');
    if v_key not in ('my-fit-v1','confirmed-references-v1') or v_id !~ '^[A-Za-z0-9_-]{1,128}$'
      or v_kind not in ('name','url') or pg_catalog.char_length(v_text) not between 1 and 1000
      or pg_catalog.char_length(v_size) not between 1 and 100
      or v_text ~ '[[:cntrl:]]' or v_size ~ '[[:cntrl:]]'
      or (v_kind = 'url' and (v_text !~ '^https://[^/@?#[:space:]]+[.][^/@?#[:space:]]+(/[^@?#[:space:]]*)?$'
        or v_text ~ '^https://[^/]*:' or v_text ~ '^https://[0-9]+([.][0-9]+){3}(/|$)'))
      or (v_kind = 'name' and (v_text ~* '(^[a-z][a-z0-9+.-]*:|^//|://|^www[.])'))
    then raise exception 'invalid import metadata' using errcode = '22023'; end if;
    -- The fingerprint is computed on the server, not trusted from the client.
    v_fingerprint := pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.jsonb_build_array(v_kind, v_text, v_size)::text, 'UTF8'));
    select r.* into v_prior from fitmatch.wardrobe_import_receipts r
      where r.owner_id = v_owner and r.legacy_key = v_key and r.legacy_id = v_id;
    if found then
      return query select v_key, v_id,
        case when v_prior.fingerprint <> v_fingerprint then 'conflict'
             when v_prior.wardrobe_item_id is null then 'deleted' else 'unchanged' end::text,
        v_prior.wardrobe_item_id;
      continue;
    end if;
    insert into fitmatch.wardrobe_items(owner_id,input_kind,input_text,purchased_size_label)
      values(v_owner,v_kind,v_text,v_size) returning id into v_wardrobe_id;
    insert into fitmatch.wardrobe_import_receipts(owner_id,legacy_key,legacy_id,fingerprint,wardrobe_item_id)
      values(v_owner,v_key,v_id,v_fingerprint,v_wardrobe_id);
    return query select v_key,v_id,'inserted'::text,v_wardrobe_id;
  end loop;
end;
$$;
revoke all on function fitmatch.import_wardrobe_metadata(jsonb, boolean) from public, anon, authenticated;
grant execute on function fitmatch.import_wardrobe_metadata(jsonb, boolean) to authenticated;
commit;
