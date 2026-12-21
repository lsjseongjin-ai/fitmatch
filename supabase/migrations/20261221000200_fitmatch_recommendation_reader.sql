-- v13.2: narrow server-only read capability, no browser access or login secret.
begin;
-- Supabase's migration administrator has CREATEROLE but is not necessarily
-- a superuser. PostgreSQL 17 supports a transaction-local self grant of SET
-- for a newly created role, without granting back ADMIN or inheriting rights.
set local createrole_self_grant = 'set';
create role fitmatch_recommendation_reader nologin inherit;
grant usage on schema fitmatch to fitmatch_recommendation_reader;

-- One snapshot per request. Fetch one extra row so an oversized result is
-- rejected by the server instead of silently returning partial sizes.
create function fitmatch.read_recommendation_rows(p_variant_id uuid)
returns setof fitmatch.recommendation_rows
language sql stable security definer set search_path = '' as $$
  select r.* from fitmatch.recommendation_rows r
  where (p_variant_id is null or r.variant_id = p_variant_id)
    and r.measurement_key in ('waist_flat_width','hip_flat_width','thigh_flat_width',
      'hem_flat_width','rise','pants_length')
  order by r.size_id,r.measurement_key
  limit 6001
$$;
revoke all on function fitmatch.read_recommendation_rows(uuid) from public, anon, authenticated, service_role;
grant execute on function fitmatch.read_recommendation_rows(uuid) to fitmatch_recommendation_reader;
commit;
