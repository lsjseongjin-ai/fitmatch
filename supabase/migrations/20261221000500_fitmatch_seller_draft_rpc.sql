-- Narrow authenticated RPCs for the local seller center. Drafts remain private.
begin;
create function public.fitmatch_list_seller_organizations(p_offset integer default 0)
returns table(organization_id uuid, name text, role text, feed_key text)
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode='42501'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select o.id,o.name,m.role,o.feed_key
    from fitmatch.seller_memberships m join fitmatch.seller_organizations o on o.id=m.organization_id
    where m.user_id=auth.uid() order by o.name,o.id limit 101 offset p_offset;
end;
$$;

create function public.fitmatch_list_seller_drafts(p_organization_id uuid, p_offset integer default 0)
returns table(draft_id uuid, created_at timestamptz, product_count integer)
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from fitmatch.seller_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid())
  then raise exception 'seller membership required' using errcode='42501'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'invalid offset' using errcode='22023'; end if;
  return query select d.id,d.created_at,pg_catalog.jsonb_array_length(d.payload->'products')
    from fitmatch.seller_drafts d where d.organization_id=p_organization_id and d.feed_digest is not null
    order by d.created_at desc,d.id desc limit 21 offset p_offset;
end;
$$;

create function public.fitmatch_get_seller_draft(p_organization_id uuid, p_draft_id uuid)
returns table(draft_id uuid, created_at timestamptz, feed_key text, products jsonb)
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from fitmatch.seller_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid())
  then raise exception 'seller membership required' using errcode='42501'; end if;
  return query select d.id,d.created_at,d.payload->>'feed_key',d.payload->'products'
    from fitmatch.seller_drafts d where d.organization_id=p_organization_id and d.id=p_draft_id and d.feed_digest is not null;
end;
$$;

create function public.fitmatch_submit_seller_draft(p_organization_id uuid,p_feed_key text,p_products jsonb,p_confirmed boolean)
returns table(draft_id uuid,result text)
language sql security invoker set search_path = '' as $$
  select * from fitmatch.submit_seller_feed_draft(p_organization_id,p_feed_key,p_products,p_confirmed);
$$;

revoke all on function public.fitmatch_list_seller_organizations(integer),
  public.fitmatch_list_seller_drafts(uuid,integer),public.fitmatch_get_seller_draft(uuid,uuid),
  public.fitmatch_submit_seller_draft(uuid,text,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.fitmatch_list_seller_organizations(integer),
  public.fitmatch_list_seller_drafts(uuid,integer),public.fitmatch_get_seller_draft(uuid,uuid),
  public.fitmatch_submit_seller_draft(uuid,text,jsonb,boolean) to authenticated;
commit;
